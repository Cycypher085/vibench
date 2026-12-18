---
created: 2026-12-18
tags:
  - coordinator
  - clocks
  - prompts
  - brief
  - notifications
---

# 空闲提醒只在该问「要不要归档」时叫醒 Router；Question 的再通知每个 Coordinator 一条；你在页面上操作时提问和回复不推

> 状态：用户于 2026-12-18 确认 Q193、Q194、Q195，后以 Q207、Q208（D65）更新了空闲记录的去向。
>
> - Q207 取代 Q193 中的随批送达。手上有未完成 Task 时，空闲记录只在 Thread 上显示，Router 收不到。
> - Q208 确认「排着」的灰字维持现状，不改 Web（验收标准 A）。
> - Q195：Question 的再通知合并在这一轮一起改，改到什么程度由规划定，写在「二」。
> - Q204：做「你正看着就不推手机」，让提问和回复先等几秒。自成一段，写在文末的「三」，PRD 和 Tech Design 都在那里。

## PRD

### 背景

2026-12-18 下午，用户离开了一个多小时。回来时 Thread 上多了几行「系统 xxx 空闲 10 分钟」，每行后面跟着 Coordinator 的一段话，最后一段还提了一个 Question：「五个 Worker 都在空等你，要不要先把它们停下来？」。Coordinator 自己在那段话里说：「它们每十分钟报一次空闲，我就得跟你说一次，纯属噪音。」

下面的数都从 live 的库和设备库里读出来（`pnpm coordinator:inspect crd_01MA0TJ0E1YMM5MBBEHRJMCRBT … --db ~/.vibench/data/vibench.sqlite`，每个回合的 token 和花费取 claude 自己在回合结束时报的），脚本和导出在 `tmp/2026-12-18-idle-reminder/`。

#### 用户离开的那 106 分钟

用户最后一次输入是 13:51:17，回来答题是 15:37:00。

| 量什么 | 结果 |
|---|---|
| 空闲提醒 | **4 条**，涉及 3 个 Worker：14:09 hero-lead-copy、14:23 work-report-page、14:24 hero-lead-copy（新的一段）、14:25 hero-redesign |
| 14:25 之后 | 到 15:37 用户回来，71 分钟里 Thread 上没有新记录。**系统没有每十分钟重复提醒** |
| Router 为此多跑的回合 | 4 个，每条提醒一个（这 4 条都是单独叫醒它的） |
| Router 的回复 | 4 段，共 1,469 字 |
| Router 的工具调用 | 3 次：给另一个 Worker 派了一件能先做的活、开了 F8、提了 Q176 |
| token 和花费 | 读缓存 983,434、写缓存 5,674、输出 4,301，合 $0.66 |
| 对被提醒的 Worker 做了什么 | 没有一条导致归档或换人。1 条把「等你看两页」补记成了 Flag（F8），1 条只回了一段话，1 条提了 Q176 |
| Q176 的连带 | 这道题推送了 4 次；用户回来先答它；Router 为这句回答又跑一个回合（$1.59，其中绝大部分是缓存过期后重写 157,498 token，这笔钱谁先叫醒它都要付，只是落在了一个没有内容的回合上） |
| 后 3 条是第 1 条引出来的 | Router 被第 1 条叫醒后给两个 Worker 各发了话，它们各做完一个回合、各开始新的一段空闲，10 分钟后各被提醒一次 |
| 同一时段的手机推送 | **21 条**：Question 20 条（Q172 到 Q176 五组，每组首次 1 条加再通知 3 条），Flag 1 条 |

两个印象和事实不符：

- 「每十分钟报一次」不成立。规则是每段空闲只提醒一次，这个 Coordinator 的 97 条提醒里没有一条是同一段的重复。Router 自己也误会了，Q176 就是这个误会的产物。
- 用户离开期间最吵的不是空闲提醒，是 Question 的通知：5 组题各自计时，106 分钟推了 20 条，其中 15 条是再通知。

#### 这个 Coordinator 的全部空闲提醒

只看 4 条判断不了机制。从 2026-12-17 09:41 到 12-18 16:26：

| 量什么 | 结果 |
|---|---|
| 空闲提醒 | 97 条，49 个 Worker，占全部系统记录的 69% |
| 单独叫醒 Router 的 | 72 条，70 个回合，占 Router 全部 521 个回合的 13% |
| 这 70 个回合的花费 | $7.70（Router 总花费 $137.52 的 5.6%），读缓存 1,136 万 token，回复 19,321 字 |
| 其中只回了一段话、没有任何工具调用的 | 46 条（64%），回复 11,163 字 |
| 其中归档了那个 Worker 的 | 7 条（10%） |
| 发生时用户 15 分钟内有过输入的 | 97 条里 76 条 |

把 97 条按「Worker 手上还有没有没做完的 Task」分开，差别很大：

| | 提醒 | 单独叫醒 Router | 归档了它 | 只回一段话 |
|---|---|---|---|---|
| 手上没有没做完的 Task | 11 | 8 | 5（63%） | 2 |
| 手上还有没做完的 Task | 86 | 64 | 2（3%） | 44（69%） |

那 44 段话都是一个意思：「它空闲是预期的，在等你看 A38-2 / 等 T18 合并 / 等 DNS 生效，我留着它」。

#### 空闲提醒的根因

空闲提醒的本意写在 `foundation/12`：**兜底 Router 忘了归档**。它问 Router 的其实是一个问题：这个 Worker 还要不要。

而 Router 的提示词同时规定：手上有 `doing` 或 `submitted` Task 的实施者要留着。所以 Worker 手上还有 Task 时，这个问题的答案早就定了。Router 被叫醒后没有事可做，但每个回合必须以一段回复结束，于是产出一段「它在等什么、我留着」。这段话对用户没有新信息，还会被带进下一次换会话的简报。

用户不在只是让这些话更刺眼：没人接话，Thread 的末尾全是它们。但 97 条里 76 条发生在用户在场的时候，问题不是「用户不在」造成的。

#### 这个 Coordinator 的全部手机推送

从 12-17 09:41 到 12-18 17:11，31 个半小时，一共记了 **436 条**要推的通知：

| 哪一种 | 条数 | 发生在你自己输入后 5 分钟内的 |
|---|---|---|
| 提了一组 Question（135 组，199 题） | 135 | 102 |
| Question 的再通知 | 89 | 20 |
| Coordinator 回复了你 | 153 | 153 |
| Worker 回复了你（你在它的会话里说的话） | 49 | 47 |
| Flag 挡住了进展 | 10 | 8 |

Question 的再通知现在按组各自计时（D305）：每组提出后第 10、30、70 分钟……各推一次。同时开着几组就是几倍，而且前后脚提的几组每次都前后脚到：前后两条相隔不到 90 秒的有 55 次。离开的那 106 分钟里，14:24 到 14:26、14:44 到 14:46、15:24 到 15:26 各连着来了 3 条。

### 目标

1. Worker 空闲时，只有「它没活了、该不该归档」这一种情况叫醒 Coordinator。手上还有 Task 的 Worker 空着，不再让 Coordinator 多跑回合、多说话，也不再占换会话的简报。
2. 没答的 Question，不管开着几组，每次只提醒一条；你刚在这个 Coordinator 里有过动作就不提醒。新提的问题照旧立刻推。
3. （Q204，见「三」）你正在这个 Coordinator 的页面上操作时，它的提问和回复不推；为此提问和回复改成先等 5 秒再推。

### 功能与交互

#### 一、空闲提醒

1. **手上没有没做完的 Task 的 Worker 空闲满 10 分钟**：和现在一样。Thread 上一行「系统 X 空闲 10 分钟」，Coordinator 被叫醒一次，归档它或者说明为什么留着。同一段空闲不再提醒。
2. **手上还有没做完的 Task 的 Worker 空闲满 10 分钟**，Thread 上照旧出现那一行，只有用户看得到。Coordinator 不被叫醒，不回话。
3. **用户后来发话或另一个 Worker 交回结果**，Coordinator 收到新消息，输入里不带之前的空闲记录。
4. **Worker 的最后一个 Task 刚被标成完成、Coordinator 没有归档它**：不立刻提醒，从 Task 了结的时刻起再满 10 分钟才提醒。
5. **所有事都停了**（没有 Worker 在工作、没有开着的 Question 和挡着工作的 Flag、没有提醒）而 Task 没做完：照旧由「全局静默」在 8 分钟后叫醒 Coordinator，那条记录里列着每个 Worker 的状态。这是手上有 Task 的 Worker 被忘掉时的兜底，规则不变。
6. **换会话的简报**：不再带空闲记录。新会话从简报的 Workers 一节看每个 Worker 现在的状态。
7. **不变的**：接管中的 Worker 等用户 30 分钟的提醒、停滞的提醒、全局静默、空闲释放进程。

按新规则重放 12-18 下午那一段，五个 Worker 手上都有 Task，4 条空闲记录只在 Thread 上显示，Coordinator 多跑 0 个回合、多说 0 段话，Q176 不会因此出现。

#### 二、Question 的再通知

8. **新提一组 Question**：和现在一样，提问当下立刻推一条，一组一条，写着这一组的第一题。它在通知栏里有自己的位置，不会被后面的再通知顶掉。
9. **有题没答**：一个 Coordinator 只有一条再通知的线。最近一次提问之后第 10、30、70 分钟……（间隔每次加倍，最长 24 小时）各来**一条**，不管开着几组。
   - 标题：`〈Coordinator 的标题〉 · 5 个问题等你回答`（只有一题时是「有问题等你回答」）
   - 正文：等得最久的那一题（替 Worker 问的写「〈Worker〉 问：…」），另起一行「最久的已经等了 70 分钟」（只有一题时是「已经等了 70 分钟」）
   - 点开：等得最久的那一组。
   - 新的一条替换上一条再通知，通知栏里一个 Coordinator 最多一条再通知。
10. **又提了新的一组**：它自己那条立刻到（第 8 条）；再通知的间隔回到 10 分钟，从这次提问重新算。
11. **你刚在这个 Coordinator 里有过动作**（说了一句话、答了其中一组、在页面上读到了新内容）：从那一刻起重新等一个间隔，这段时间不来再通知。间隔不因此变短：已经加倍到 40 分钟的，就从你的动作起再等 40 分钟。
12. **题都不再开着**（答了、跳过、取消）：不再来。
13. **不变的**：再通知不叫醒 Coordinator，Thread 上没有记录；回复、Flag、Coordinator 停下这三种通知不动。

按新规则重放离开的那 106 分钟：Question 的推送从 20 条变成 9 条。5 条是提问当下的（13:59、14:14、14:15、14:16、14:25），4 条是再通知（14:09、14:35、14:55、15:35）。连着 3 条的那三次都没有了。

**会不会压住真正紧急的问题：**

- 新问题那一条不动：立刻推、不等、不合并、不被顶掉。
- 新问题提出后的提醒时刻（第 10、30、70 分钟）和今天对这一组的一模一样。
- 较早的题搭最新那组的节奏，提醒只会比它自己的节奏更密。例外有两种，都会让一条再通知晚到：一是它自己到点的前后刚好有新提问，最多晚 10 分钟，而那次新提问刚让手机响过；二是第 11 条，那时你就在这个 Coordinator 里，「等你处理」里列着这些题。
- 每条再通知都数全部没答的题，没有哪一题会一直提醒不到。
- 一直没人理时，两次推送之间最长的间隔和今天只开着一题时一样（10、20、40 分钟……最长 24 小时）。
- Question 没有「紧急」这个属性，程序分不出哪题急，这次也不加。必须马上处理的事 Coordinator 用挡住进展的 Flag，那是另一种通知。

### 不做的事

空闲提醒：

- **不做「用户多久没操作算 AFK」**。单独叫醒 Router 的 72 条里，用户已经 15 分钟没动的只有 19 条，30 分钟没动的只有 4 条。新规则下它在空闲这条线上已经没有可省的。（「用户在不在」用在了再通知上，见第 11 条，那里不需要新的信号。）
- **不做提醒间隔的指数退避**。同一段空闲本来就只提醒一次，没有间隔可以加倍。改成「同一个 Worker 的第 n 次提醒要空闲满 10×2ⁿ⁻¹ 分钟」，回放下来只少 22 条（单独叫醒的少 17 条），还会推迟 3 条真正导致归档的。它按次数压，不看原因。
- **不按「Worker 在等的是哪个 Question / Flag」逐个判断**。系统只在 Router 提问时写了 `for_worker` 才知道（129 次提问里 39 次，30%）；按「提问那一批里有没有它的回复」去推，回放只挡住单独叫醒的 72 条里的 24 条，而且会把 14:23 那条挡掉——那一条正好让 Router 补开了 F8。「手上有没有 Task」是系统已经确切知道的，挡住 64 条。
- **不做合并窗口**（几个 Worker 前后脚空闲合成一条）。手上有 Task 的只在页面显示；手上没 Task 的两天只有 8 次。
- **不做「你不在时这些 Worker 空等了」的汇总**。你回来时要看的是「等你处理」里的 Question 和 Flag；哪些 Worker 空着，Workers 栏和 Thread 上那几行已经写着。
- **不改 10 分钟这个阈值**，不改 Thread 上那一行的文字，不改 Web 的 Thread（「排着」见验收标准 A）。

Question 的通知：

- **不合并提问当下的那一条**。前后脚提的几组（135 组里有 24 组离上一组不到 90 秒）仍然各推一条。要合就得让新问题等一会儿再推，这一轮不为它引入延迟。
- **不让提问当下的那几条共用通知栏里的一个位置**。共用的话，新问题会顶掉上一题的文字。所以通知栏里最多是「每组一条首次的，加一条再通知」。
- **「你正看着就不推手机」不在「二」里做。** 「二」只动再通知那 89 条。写这一条时它还是给你的建议（KI-188），你之后定了做（Q204），方案在「三」；当时写的「靠已读位置」没有采用，原因见「三 · 不做的事」。
- **不加 Question 的紧急程度**，不改 Autopilot 那一支（没做），不改 10 分钟和 24 小时这两个数。

### 验收标准

空闲提醒：

1. Worker 手上有没做完的 Task，空闲满 10 分钟：Thread 上有一行「X 空闲 10 分钟」，Coordinator 没有因此多回一段话。
2. 之后用户说一句话，这一批里只有新消息和其他应送的内容，不带那条空闲记录。
3. Worker 手上没有没做完的 Task，空闲满 10 分钟：Coordinator 被叫醒一次；之后同一段空闲没有第二次。
4. Coordinator 把 Worker 最后一个 Task 标成完成而没有归档：提醒出现在 Task 了结 10 分钟之后，不是马上。
5. 五个 Worker 手上都有 Task、都空着、有 Question 开着、用户 100 分钟不说话：Coordinator 多跑 0 个回合，没有新的回复和 Question。
6. 换会话后，新会话收到的简报里没有空闲记录。
7. 升级那一刻已经提醒过的空闲段，不再补记一条。
8. 接管中的 Worker 的 30 分钟提醒、停滞、全局静默和升级前一样。

Question 的再通知：

9. 提一组 Question：立刻记一条通知，内容和现在一样。
10. 前后提了三组、没人理：从最后一次提问起第 10、30、70 分钟各只记一条再通知，题数是三组没答的题加起来，指向最早那组，等待时间从最早那组算。
11. 只开着一组时，再通知的时刻（第 10、30、70 分钟）和改之前一样。
12. 再通知记过两次之后又提一组：下一条再通知在这次提问之后 10 分钟。
13. 用户说了一句话、答了其中一组、或已读位置前进了：下一条再通知从那一刻起再等一个当前的间隔。
14. 最早那组答完：下一条指向还开着的里面最早的。都不再开着：不再记。
15. 再通知期间 Thread 没有新记录，Coordinator 没有新的回合。
16. 手机上：再通知的标题、正文、点开去哪符合第 9 条；新的一条替换上一条再通知，不替换提问当下的那几条。
17. 升级时已经开着的题：不报错；再通知从最近一次提问重新算（见风险 8）。

**需要在实际使用时确认的两处**

- **A. 「排着」的灰字**。用户看过 T97 走查截图后确认保持原样（Q208）。按 Q207，手上有 Task 的空闲记录没有待送的批次，因此用现有的普通系统行显示。
- **B. 通知栏里的样子**。发布后在手机上看一次：开着几组题时，通知栏里是每组一条首次的，加一条「N 个问题等你回答」的再通知。要不要让再通知出现时把首次的那几条收掉，看了再定。

## Tech Design

### 方案

#### 一、空闲提醒

空闲时钟（`packages/coordinator/src/clocks/idle.ts`）根据 `tasksOnHand` 写 `worker_idle`。手上没有未完成的 Task 时记 `expects: 'act'`。还有 Task 时记 `expects: null`，只在 Thread 上显示，不进批次，不影响全局静默，Router 的工具也读不到。

关键决定：

1. **按「手上有没有没做完的 Task」分，不按等的是谁分。** 这是系统确切知道的事实，和提示词里「有 Task 的实施者留着」是同一条线。回放：单独叫醒的 70 个回合剩 8 个（少 89%，$6.75），留下的 8 个里 5 个归档了 Worker。
2. **有未完成 Task 时空闲记录只给用户看**（D65）。T97 尝试过随批送达，提示词改了三轮，Router 仍会向用户复述没有变化的状态。用户决定直接去掉这条输入。以后考虑的定期自查不在这次实现。
3. **没 Task 的空闲从「空下来」和「手上最后一个 Task 了结」里较晚的算起。** 不然 Router 刚在一个回合里把 Task 标成完成、决定先留着它，下一轮时钟（最多 5 秒后）就又把它叫醒。
4. **Router 的提示词**（`packages/prompts/src/coordinator/router.ts`）
   - 时钟段写明 `You receive one ordinary idle reminder per idle spell, only when the Worker has no unfinished Task. Archive it unless you or the user still need it.`
   - 批次段保留 `For a batch of system records only, report what changed for the user and use just one line if nothing changed.`
   - 第一句纠正的就是「每十分钟报一次」的误会。
5. **Router 的简报不带 `worker_idle`**（`composer/brief.ts` 的 `forRouter`）。Worker 现在的状态在简报的 `## workers` 一节里。Router 对它们的回复不单独处理：改完之后「只为空闲而跑的回合」基本不再产生。实测 Router #16 的简报：最新 30 条整条保留的记录里有 10 条属于那一段（3 条提醒、4 段回复、F8、Q176 和回答），2,945 字，占整份简报的 8%。
6. **「排着」不改**（Q208）。Web 现有判断只把 `expects` 非空而未入批的记录放在「排着」。

用户和 Router 提的候选，回放结果（基数：97 条提醒，其中单独叫醒 Router 的 72 条）：

| 做法 | 少多少提醒 | 少多少单独叫醒 | 问题 |
|---|---|---|---|
| 同一段内指数退避 | 0 | 0 | 同一段本来就只提醒一次 |
| 按 Worker 跨段退避（第 n 次要空闲 10×2ⁿ⁻¹ 分钟） | 22 | 17 | 不看原因；推迟 3 条导致归档的 |
| AFK：用户 15 分钟没输入就不提醒 | 21 | 19 | 单独叫醒的 72 条里 53 条发生在用户 15 分钟内有输入时；要新的在场信号 |
| AFK：30 分钟 | 4 | 4 | 同上 |
| 等用户的不提醒（按 `for_worker`、提问那一批里有它的回复、Flag 关联它的 Task 来认） | 32 | 24 | 靠推断，会挡掉该补记的（F8 那条） |
| 2 分钟合并窗口 | 24 | — | 只减条数，Router 照样每次说一段 |
| **手上有 Task 的只在页面显示（本方案）** | 0 | **64** | 被忘掉的有 Task 的 Worker 少一次专门的叫醒，见风险 1 |

#### 二、Question 的再通知

再通知从「每组一个时钟」改成「每个 Coordinator 一个时钟」，记成一种新的通知 `question_reminder`。提问当下的那条 `question` 不动。

每轮时钟对一个 Coordinator（`packages/coordinator/src/clocks/questions.ts`）：

```
open  = 这个 Coordinator 里 open 的题；没有就什么都不做
asked = 最近一次提问的时刻（所有组里 created_at 最晚的，不论状态）
again = asked 之后记过的 question_reminder
k     = again 的条数
seen  = 用户在这个 Coordinator 里最近一次说话或回答（user.message、user.answer，取消的不算）
        和已读位置最近一次前进（crd_read_marks.updated_at，各用户里最晚的）中较晚的；都没有就不算
base  = asked、again 的最后一条、seen 三者最晚的
due   = base + min(questionRemindMs × 2^k, backoffCapMs)，且不早于 reopened_at + questionRemindMs
now ≥ due：记一条 question_reminder
```

记下的那一行：`ref` 是等得最久的那一组（还有 `open` 的题的组里提出最早的）的第一题的短 ID，`occurrence` 是这个 Coordinator 已有的 `question_reminder` 里最大的加一，`payload` 是那一组第一道 `open` 的题、替谁问、提问的 entry、`count`（这个 Coordinator 全部 `open` 的题数）、`waitedMs`（从那一组提出算起）。

关键决定：

7. **动 D305 的哪一部分。** D305 原文四句：「通知是一组一次，再通知也是一组一次。起点是这一组提出的时刻，组里所有题都不再 `open` 才停；到点时整组一起处理。」
   - 不动：通知（提问当下那一条）一组一次；到点时整组一起处理（那是 Autopilot 开着的那一支，没做，以后做时每组的等待时间仍然从它自己的 `created_at` 算得出）；跳过的题离开等待（D303）。
   - 改：「再通知也是一组一次」改成一个 Coordinator 一次；「起点是这一组提出的时刻」改成这个 Coordinator 最近一次提问；「组里所有题都不再 `open` 才停」改成这个 Coordinator 没有 `open` 的题才停。
   - D198 的「间隔加倍」保留，从每组一条线变成每个 Coordinator 一条线。
8. **新提问把间隔归零。** 只开着一组时，时刻和现在完全一样（`asked + 10、30、70 分钟`）。不归零的做法（间隔从「有题开着」起一直加倍）回放下来只再少 7 条，却会让一个新问题的第一次提醒落在几十分钟甚至几小时之后。
9. **用户的动作只顺延、不归零。** 说话、回答、读到新内容都说明人就在这个 Coordinator 里；从那一刻起再等一个当前的间隔。间隔不回到 10 分钟：故意放着不答的题，不该在用户每说一句话之后 10 分钟就响一次。
10. **在场的信号只用包里已有的两样**：Thread 上用户的 entry，和已读位置（`crd_read_marks`，桌面只在人在场时上报、手机在 Thread 没被盖住时上报）。不加接口，不让 Web 多报什么。
11. **`question_reminder` 是单独的一种 `event`，不复用 `question` 加 `occurrence`。** 一行是「提了一组」还是「这个 Coordinator 还有题没答」从 `event` 上就分得清，topic 和 tag 也各按各的；升级时库里旧的再通知（`question`、`occurrence > 1`）不会被新时钟数进 `k`。
12. **再通知在手机上占每个 Coordinator 一个位置。** topic 是 `crd:<Coordinator ID>:question_reminder`，tag 是 `vibench:<主机>:crd:<Coordinator ID>:question_reminder`，都不带 `ref`：等得最久的那组换了，新的一条照样替换旧的。提问当下那条的 topic 和 tag 不变（每组一个）。
13. **推送的内容加一种 `event`，所以加 `API_VERSION`。** `CoordinatorPushNotice.event` 多一个 `question_reminder`，带和 `question` 同形状的 `question` 块。

回放（同一个 Coordinator，31 个半小时；脚本 `tmp/2026-12-18-idle-reminder/question-replay.py`，「按组」一行和库里实际记的 224 条只差 1 条）：

| 做法 | Question 的推送 | 其中再通知 | 前后不到 90 秒的 | 离开的 106 分钟 |
|---|---|---|---|---|
| 现在：按组各自计时 | 224 | 89 | 55 | 20（再通知 15） |
| 合成一条，间隔从「有题开着」起一直加倍 | 164 | 29 | 28 | 8（3） |
| 合成一条，新提问把间隔归零 | 171 | 36 | 27 | 9（4） |
| **上一行加上用户说话、回答后顺延（本方案）** | **162** | **27** | 24 | 9（4） |

「读到新内容后顺延」没有历史记录可以回放（已读位置只存最新的一个），实际只会比 27 条更少。剩下「前后不到 90 秒」的 24 次是前后脚提的几组各自的首次通知，见「不做的事」。

### 数据变动

不加表，不加列，没有迁移。

- `crd_workers.idle_reminded_for` 仍用 `<起点>`（普通空闲已记过）和 `conversation:<起点>`（接管中的提醒）。旧规则已提醒过的同一段普通空闲不补记（验收标准 7）。
- `crd_notices.event` 多一种取值：`question_reminder`。库里旧的再通知行（`event` 是 `question`、`occurrence` 大于 1）留着，照常了结和清理，以后不再新写这种行。

### 接口变动

空闲提醒：

- `worker_idle` 这种 entry 的 `expects` 以前恒为 `act`，以后可能是 `null`。内容的形状不变（`event`、`worker`、`since`、`tasks`）。HTTP 类型不变（`packages/http/src/coordinators.ts`）：`expects` 的取值没有新增。这一部分不加 `API_VERSION`；实现后用 `pnpm api:contract`（不带 `--record`）确认指纹没变，变了就按 `packages/connection/AGENTS.md` 处理并在交付时说明。
- `packages/coordinator/src/clocks/on-hand.ts` 多一个读取：这个 Worker 被派过的 Task 里最近一个了结（`done`、`dropped`）的时间，没有是空。
- Router 的系统提示词更新两段（决定 4），给 Router 看的空闲记录文字（`workerIdleText`）不变。

Question 的再通知：

- Coordinator 包：`NoticeEvent` 加 `question_reminder`，`payload` 用现有的 `QuestionNoticePayload`（`count` 在这里是整个 Coordinator 的，`waitedMs` 是等得最久那组的）。`notices.check`：还有 `open` 的题、而且没有更新的 `question_reminder` 时是 `live`，否则 `obsolete`；期限和别的一样是一天。`question` 的判断不动。
- HTTP 契约（`packages/http/src/push.ts`，单独提交）：`CoordinatorPushNotice.event` 加 `'question_reminder'`；`question` 块的说明写清两种 `event` 各自的含义（`question`：这一组的题数，`waitedMinutes` 是 null；`question_reminder`：这个 Coordinator 全部没答的题数，`waitedMinutes` 是等得最久那组等了几分钟，`ref`、`text`、`forWorker`、`askedEntry` 是那一组的）。`question` 的 `occurrence` 以后恒为 1。
- `API_VERSION` 加一（现在是 143，提交时取当时的值加一，别的 Worker 可能先加过），同步 `apps/server/src/http/api-contract.ts` 里通知的内容、topic 和 tag 的组成，在根目录 `pnpm api:contract --record --base HEAD`。
- Server：`coordinator-notices.ts` 的 `content` 认新的 `event`；`push.ts` 的 `topicOf` 对它不带 `ref`。
- Web：`lib/push-notice.ts` 认新的 `event`，标题、正文、tag、点开去哪见「功能与交互」第 9 条。

### 风险与待定

1. **手上有 Task 的 Worker 被 Router 忘了，而别的事一直在动、或者一直有 Question 开着**：以后没有专门叫醒 Router 的那一次。一直没有 batch、也没有球在别处时由全局静默兜底。用户在 Workers 栏里看得到它空着。接受。
2. **回复复述空闲记录**。见决定 2，D65 已移除这条输入。
3. **提示词只对之后新开的 Router 会话生效**。时钟规则发布即生效，已开的会话也不会收到新增的页面记录。
4. **回放只有一个 Coordinator**（两天、97 条提醒、224 条 Question 推送），是一个用户的用法。比例换个项目会不同，方向不依赖具体数字。
5. **「排着」维持现状**，见验收标准 A。
6. **已读位置在前进而人其实没在看**：桌面要窗口有焦点而且 60 秒内有过操作才上报，手机要 Thread 没被盖住。误报时再通知只是顺延一个间隔，不会丢。
7. **一条再通知发不出去期间又提了新的一组**：两条都还作数，恢复后会各发一次。少见，接受。
8. **升级后的第一轮**：还有题没答的 Coordinator，新时钟不认旧的再通知，多半立刻到点，各发一条合并的再通知，之后 20、40 分钟……每个这样的 Coordinator 多一条，只此一次。
9. **`API_VERSION` 和别的 Worker 撞号**：`packages/connection/src/version.ts`、`api-contract.ts` 和指纹文件是全仓库共用的。提交前看 HEAD 的值；工作区里有别人没提交的同文件改动时先问 Router 谁先提交。
10. **通知栏里首次的和再通知并存**，见验收标准 B。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

空闲提醒：

- `packages/coordinator/src/clocks/idle.ts` 的 `idleClock`：每轮时钟对每个 `active`、state 是 `idle`、`replyInFlight` 为假、没有排着的输入的 Worker，算这段空闲的起点（`spellStart`：进入空闲、替它问的 Question 最近了结、reopen、最近一次交回，取最晚），超过 `idleRemindMs`（默认 10 分钟，`host.ts` 的 `DEFAULTS`）而 `idle_reminded_for` 不是这个起点，就 `setIdleReminded` 并 `appendEntry` 一条 `system.event`，`expects: 'act'`，内容 `{ event: 'worker_idle', worker, since, tasks }`。`tasks` 来自 `clocks/on-hand.ts` 的 `tasksOnHand`（派给它、不是 `done` 或 `dropped` 的）。
- 替它问着 Question（`ask_user` 带 `for_worker`）的 Worker 是 `waiting_user`，不进这里；接管中的走同一个函数的 `conversation_idle` 分支，阈值 `conversationIdleMs`，键是 `conversation:<起点>`。
- `control/thread.ts` 的 `pendingForRouter`：还没送出的 entry 里有 `reply` 或 `act` 才建 batch；`info` 只跟着走。
- `clocks/quiet.ts`：`ballOf` 里 `pending` 只看能叫醒 Router 的；`stirredAfter` 只数 `act`、`reply`。
- `composer/brief.ts` 的 `routerBrief`：`forRouter` 留下 `expects` 不为空的 entry 和 Router 自己的调用、回复；最新 `briefRecentEntries`（30）条整条保留，更早的一行一条，超出 `briefBudgetChars`（40,000）先丢早的行。`commandTraces` 是已有的「某类 batch 不进简报」的先例。
- `packages/prompts/src/coordinator/router.ts` 的 `routerSystemPrompt`：时钟一段和 batch 一段的原文见决定 4。`clocks.ts` 的 `workerIdleText` 只陈述事实。
- Web（`apps/web/src/lib/coordinator-thread.ts`）：`expects` 不为空、还没进 batch 的 entry 进「排着」；`worker_idle` 的一行文字是「X 空闲 N 分钟」。
- 设计依据：`kb/docs/coordinator/foundation/12-sessions-clock-faults.md`「3. 空闲的提醒」，原 plan `kb/plans/coordinator/clocks-and-recovery.md`「空闲」。

Question 的再通知：

- 提问当下：`store.ts` 的 `recordQuestionNotice` 在 `ask_user` 的事务里记一行 `question`（`ref` 是这组第一题，`occurrence` 1，`count` 是这组的题数）。
- 再通知：`clocks/questions.ts` 的 `questionClock` 按组（同一个 `asked_entry`）看这组最近一条 `question` 通知，第 n 次之后过了 `questionRemindMs × 2^(n-1)`（不超过 `backoffCapMs`，默认 24 小时）、且 reopen 之后过了一个时限，就记第 n+1 次（`waitedMs`、这组还开着几题）。不写 Thread，不叫醒 Router。
- 还作不作数：`notices.ts` 的 `holds`，`question` 是「这组还有 `open` 的题，而且没有同一个 `ref` 更新的一条」。
- 投递：`apps/server/src/domain/coordinator-notices.ts`。提交后或每次 tick 处理没了结的通知：先 `check`，再给当时每个订阅建一行投递、各发一次、失败按 30 秒、2 分钟、10 分钟、30 分钟重试。`content` 把一行通知变成推送的内容；`push.ts` 的 `topicOf` 给 topic（`crd:<ID>:<event>:<ref>`）。
- 显示：`apps/web/src/lib/push-notice.ts` 的 `coordinatorDisplay`，tag 是 `vibench:<主机>:crd:<ID>:<event>:<ref>`，`renotify`；`question` 的正文在 `waitedMinutes` 不是 null 时加一行「已经等了 N 分钟」。
- 已读位置：`store.ts` 的 `markRead` 写 `crd_read_marks`（每个用户一行，`seq` 只增，`updated_at` 是它上一次前进的时刻）；Web 的 `use-desktop-reading.ts`、`use-mobile-reading.ts` 决定什么时候上报。
- 文档：`foundation/12`「4. Question 的时钟」、`kb/docs/coordinator/AGENTS.md` 的 D305、`prd.md` 5.8 里再通知那一句、`kb/docs/server-api.md`「Coordinator 的通知」、`kb/docs/web/notifications.md`「通知里显示什么」、术语表「要告诉用户的事」、`verification-steps.md` 的 X3。

### 逻辑变动

一、空闲提醒（第一个 Task）：

| 路径 | 改什么 |
|---|---|
| `packages/coordinator/src/clocks/idle.ts` | 普通空闲分两种。`tasksOnHand` 提前算。空的：起点再和「最近一个 Task 了结的时间」取晚的，键是起点，`expects: 'act'`。不空的也用起点去重，记 `expects: null`。`conversation_idle` 分支不动。文件头的注释跟着改 |
| `packages/coordinator/src/entries.ts` | 按编号读取和列表查询都过滤只显示在页面的 `worker_idle` |
| `packages/coordinator/src/clocks/on-hand.ts` | 加读「最近一个了结的 Task 的时间」的函数（`crd_tasks.status_since`，经 `crd_assignments` 找它被派过的 Task） |
| `packages/coordinator/src/composer/brief.ts` | `forRouter` 排除 `system.event` 且 `content.event === 'worker_idle'` 的 entry |
| `packages/prompts/src/coordinator/router.ts` | 决定 4 的两段 |
| `packages/coordinator/test/`、`packages/prompts/test/` | 见「测试与验证」；`test/messages/router-system-prompt*.txt`、`brief-router.txt` 重录 |
| `packages/coordinator/AGENTS.md` | 「结构」表 `src/clocks/` 一格里空闲的那几句 |
| `kb/docs/coordinator/foundation/12-sessions-clock-faults.md` | 「3. 空闲的提醒」改成两种 |
| `kb/docs/agent-messages.md` | 「Router 的会话开始」一行里空闲的那句、「时钟的系统记录」一行里 `worker_idle` 在有 Task 时只给用户看 |
| `kb/docs/verification-steps.md` | X4 拆成 X4a（没 Task，叫醒一次）、X4b（有 Task，不叫醒，不进任何批次） |
| `kb/known-issues.md` | 删掉 KI-184，改这一节开头的计数 |

二、Question 的再通知（第二个 Task，在第一个提交之后开始）：

| 路径 | 改什么 |
|---|---|
| `packages/http/src/push.ts` | `event` 加 `question_reminder`，改 `question` 块和 `occurrence` 的说明。**单独提交** |
| `packages/connection/src/version.ts` | `API_VERSION` 加一（和上一行同一个提交，或紧接着的一个；指纹文件随它） |
| `packages/coordinator/src/types.ts` | `NoticeEvent` 加 `question_reminder` |
| `packages/coordinator/src/clocks/questions.ts` | 按「方案」里那段规则重写 `questionClock`；`questionNextAt` 换成收 `base`、`k`、`reopenedAt` 的纯函数；文件头的注释跟着改 |
| `packages/coordinator/src/notices.ts` | `holds` 加 `question_reminder` 一支 |
| `apps/server/src/domain/coordinator-notices.ts` | `content` 加 `question_reminder` 一支 |
| `apps/server/src/domain/push.ts` | `topicOf` 对 `question_reminder` 不带 `ref` |
| `apps/server/src/http/api-contract.ts` | 通知的内容、topic 和 tag 的组成 |
| `apps/web/src/lib/push-notice.ts` | `COORDINATOR_REF`、`isCoordinatorNotice`、`coordinatorDisplay` 加 `question_reminder`；tag 不带 `ref` |
| 各包的 `test/` | 见「测试与验证」 |
| `packages/coordinator/AGENTS.md` | 「结构」表 `src/clocks/` 一格里 Question 的那几句 |
| `kb/docs/coordinator/foundation/12-sessions-clock-faults.md` | 「4. Question 的时钟」里 D305 那一条，按决定 7 写 |
| `kb/docs/coordinator/AGENTS.md`、`kb/docs/coordinator/prd.md` | D305 那一行后面补一句改了什么、指向这份 plan；`prd.md` 5.8 再通知那一句 |
| `kb/docs/server-api.md`、`kb/docs/web/notifications.md`、`kb/docs/glossary.md` | 「Coordinator 的通知」；「通知里显示什么」的表和 tag 那一句；「要告诉用户的事」 |
| `kb/docs/verification-steps.md` | X3 按「测试与验证」改写 |
| `kb/known-issues.md` | 删掉 KI-185，改这一节开头的计数 |

两个 Task 都会碰的文件：`packages/coordinator/AGENTS.md`（同一格）、`packages/coordinator/test/{clocks-together,clocks-together.property,clock-pace}.test.ts` 和 `test/support/clock-story.ts`、`foundation/12`、`verification-steps.md`、`kb/known-issues.md`、这份 plan 的勾选。所以先后做，不并行；各改各的那一段。

不动：`packages/protocol`、`packages/sessions`、`apps/dispatcher`、`clocks/quiet.ts`、`workers/state.ts`、`apps/web` 里除 `src/lib/push-notice.ts` 和它的测试之外的文件（Thread、「排着」、工作报告都不碰）、`landing-design/`。

### 实施步骤

**Task 一（T97）：空闲提醒。** 改动在 `packages/coordinator`、`packages/prompts` 和文档里。

- [x] 在 `packages/coordinator/test/idle.test.ts` 写验收标准 1、3、4、5、7 的用例，看它们失败
- [x] 改 `clocks/on-hand.ts`、`clocks/idle.ts`，上面的用例通过；跑 `clocks-together`、`clock-pace`、`quiet`、`clocks-together.property`，把因为多出或少了 Router 回合而变的断言按新规则改（不放宽它们原本要验的事）
- [x] `test/brief.test.ts` 写验收标准 6 的用例，看它失败，改 `composer/brief.ts`
- [x] 读 `kb/docs/agent-messages.md`，改 `router.ts` 的三句，重录快照并逐句看 diff
- [x] 改 `packages/coordinator/AGENTS.md`、`foundation/12`、`agent-messages.md`、`verification-steps.md` 的 X4
- [x] 按「测试与验证」对着真实的 claude 走 X4a、X4b 和换会话；X4b 时给「排着」截图（验收标准 A）。走查已执行，X4b 的回复仍附带未变的等待状态，三轮后停止调整，原验收标准 2 未通过，按 Q207 更新为现在的验收标准 2。
- [x] 删 `kb/known-issues.md` 的 KI-184，和代码同一个提交

**Task 二（T98，依赖 T97）：Question 的再通知。** 改动在 `packages/{http,connection,coordinator}`、`apps/server`、`apps/web/src/lib/push-notice.ts` 和文档里。

- [x] 改 `packages/http/src/push.ts` 和 `API_VERSION`，单独提交，说明里写原因
- [x] 在 `packages/coordinator/test/question-clock.test.ts` 写验收标准 9 到 15、17 的用例，`notices.test.ts` 写 `question_reminder` 作不作数的用例，看它们失败
- [x] 改 `types.ts`、`clocks/questions.ts`、`notices.ts`，用例通过；跑 `clocks-together`、`clocks-together.property`、`clock-pace`、`notices.property`，把「每组一条」的断言改成「每个 Coordinator 一条」
- [x] `apps/server/test/coordinator-notices.test.ts` 写发出去的内容和 topic 的用例，看它失败，改 `coordinator-notices.ts`、`push.ts`、`api-contract.ts`，在根目录 `pnpm api:contract --record --base HEAD`
- [x] `apps/web/test/push-notice.test.ts` 写验收标准 16 的用例，看它失败，改 `lib/push-notice.ts`
- [x] 改「逻辑变动」第二张表里列的文档
- [x] 按「测试与验证」对着真实的 claude 走改写后的 X3
- [x] 删 `kb/known-issues.md` 的 KI-185，和代码同一个提交

**T109（D65，接在 T98 之后）**。改用只在页面显示的记录，更新两处 Router 提示词快照、工具读取、假时钟测试和 X4b。

### 测试与验证

都用假时钟（`test/support/world.ts` 的 `w.tick`），不等真实时间。新写的用例要先见它失败一次。

空闲提醒：

| 验收标准 | 用例（`packages/coordinator/test/`） |
|---|---|
| 1 | `idle.test.ts`：Worker 有一个 `doing` 的 Task，空闲过阈值 → Thread 多一条 `worker_idle`、`expects` 是 `null`；Router 没有新的 batch |
| 2 | 接着 `say` 一句，新 batch 只有该消息，`worker_idle` 仍未入批，`list` 和 `read` 都读不到它 |
| 3 | 已有的用例改成 Worker 没有 Task：`expects` 是 `act`，Router 被叫醒一次，再过三个阈值没有第二条 |
| 4 | Worker 空闲过了阈值（Thread 已有空闲记录），Router 把它的 Task 标成 `done`：紧接着的一轮时钟不记；Task 了结后满一个阈值记一条 `act` |
| 5 | 五个 Worker 各有 Task、都空着，开着一个没带 `for_worker` 的 Question，推进 100 分钟：Router 的回合数不变，没有 `quiet`，Thread 上有 5 条 `expects` 为空的空闲记录 |
| 6 | `brief.test.ts`：Thread 里有 `act` 和 `null` 的 `worker_idle` 各一条，`routerBrief` 的文字里没有 `has been idle for` |
| 7 | `idle_reminded_for` 预先等于起点、Worker 有 Task：过多久都不记 |
| 8 | `clocks-together.test.ts`、`clocks-together.property.test.ts`（每轮每个对象最多一条）、`clock-pace.test.ts`、`direct.test.ts`、`hand-back.test.ts` 照跑；property test 的生成器里让一部分 Worker 带 Task，不变量不变 |

提示词在 `packages/prompts` 跑测试。在 `packages/coordinator` 用 `VIBENCH_UPDATE_SNAPSHOTS=1 pnpm test test/messages.test.ts test/in-project.test.ts` 重录，核对两种模式都只改时钟和批次段。

对着真实的 claude（`apps/e2e` 的 `pnpm stack`，Router 和 Worker 都用 Sonnet，`VIBENCH_COORDINATOR_LIMITS='{"idleRemindMs":60000,"quietMs":90000}'`，即 `kb/docs/verification-steps.md`「Coordinator 的时钟」的乙组）：

- **X4a**：让 Router 开一个 Worker 做一件小事，不建 Task，做完留着。约一分钟后一条 `worker_idle`，Router 被叫醒一次；再看三分钟没有第二条。
- **X4b**：让 Router 建一个 Task 派给 Worker，Worker 交回后告诉 Router「先别认可，等我看」，并确认 Router 为此提了 Question 或开了 Flag（不然 90 秒后全局静默会叫醒它，那是对的，但测不到这一条）。约一分钟后 Thread 上一行「X 空闲 1 分钟」，`expects` 和 `in_batch` 都为空。再观察三分钟，Router 没有新回合。说一句无关的话，保存 `crd_batch_attempts.text` 和回复，核对输入里有用户的话、没有 `has been idle for`，这条空闲记录的 `in_batch` 仍为空。
- **换会话**：X4b 之后在页面上要求换 Router 的会话，再说一句话。用 `pnpm session:inspect <新会话> items --type user_message --head 1 --db <stack 的 server.sqlite>` 看简报，里面没有 `has been idle for`。

Question 的再通知：

| 验收标准 | 用例 |
|---|---|
| 9、11 | `packages/coordinator/test/question-clock.test.ts`：一组，提问时一行 `question`；之后第 10、30、70 分钟各一行 `question_reminder`（时刻和改之前的再通知一样），没有 `occurrence` 大于 1 的 `question` |
| 10 | 相隔一分钟提三组：从第三次提问起第 10 分钟只有一行，`count` 是三组题数之和，`ref` 是第一组，`waitedMs` 从第一组算；第 30、70 分钟各一行 |
| 12 | 记过两条之后新提一组：下一行在这次提问后 10 分钟，再下一行在那之后 20 分钟 |
| 13 | 三种各一个用例：`say` 一句、答掉其中一组（`answerGroup`）、`markRead` 前进。下一行从那一刻起等一个当前的间隔（已经记过两条时是 40 分钟，不是 10 分钟）；取消的 `user.message` 不算 |
| 14 | 最早那组答完：下一行的 `ref` 是还开着的里面最早的；都答完、取消或跳过：不再记 |
| 15 | 上面各用例里 Thread 的最大 `seq` 和 batch 数在记再通知前后不变 |
| 17 | 库里预先有旧的行（`question`、同一个 `ref`、`occurrence` 2 和 3）：新时钟照「最近一次提问」算，不报唯一键冲突 |
| 时钟的入口 | 已有的 reopen、停机三小时的用例改成新的 `event`：各最多一行，下一行从它算起 |
| 作不作数 | `notices.test.ts`：`question_reminder` 在还有 `open` 的题而且是最新一条时 `live`；有更新的一条、题都不开着、Coordinator end 了是 `obsolete`；过一天是 `expired`。`notices.property.test.ts` 的生成器加上它 |
| 五种一起 | `clocks-together.test.ts`、`clocks-together.property.test.ts`、`clock-pace.test.ts`：Question 这一种的「对象」从组变成 Coordinator，每轮最多一行，换 `tick` 间隔条数一样 |
| 发出去的 | `apps/server/test/coordinator-notices.test.ts`：`question_reminder` 的推送内容（`event`、`ref`、`text`、`question` 块、`waitedMinutes` 取整）；两条 `ref` 不同的 `question_reminder` topic 相同，和 `question` 的 topic 不同。`push-coordinator.property.test.ts` 的生成器加上它（截短规则不变） |
| 16 | `apps/web/test/push-notice.test.ts`：一题和多题时的标题、正文；tag 不带 `ref`；点开的地址指向 `ref` 那一组；`question` 的显示和 tag 不变；`question` 块形状不对当读不懂 |

对着真实的 claude（甲组：`VIBENCH_COORDINATOR_LIMITS='{"stallSilentMs":90000,"questionRemindMs":60000}'`，Sonnet），**X3 改写成**：

- **做**。请 Router 先提一组两题，等它 settled 后再请它另提一组一题，都保持待答。保存 Thread 水位和 `crd_batches` 行数作为基线。从第二组的 `question` 通知的 `created_at` 起，不再对这个 Coordinator 说话、不开它的页面，观察约三分半钟，用 `$SRV` 只读查 `crd_notices`。然后答掉第一组，再观察到下一行出现。
- **核对**。两行 `question`（各自提问时，`occurrence` 都是 1）。第二次提问后约一分钟出现第一行 `question_reminder`：`ref` 是第一组，`payload.count` 是 3，`waitedMs` 从第一组算；约两分钟后第二行。答掉第一组之后的那一行 `ref` 是第二组、`count` 是 1，离回答约四分钟（Router 因为这次回答取消或答掉了第二组的话，改成核对不再有新行）。期间 `crd_batches` 和 Thread 水位只因那次回答而变。证据以数据库里记录的通知意图为准。

手机上的样子（验收标准 16、B）不在 stack 上验：stack 没有手机的订阅。由包、Server、Web 三处的测试覆盖内容，发布后用户在手机上看一次。

每个 Task 收尾在根目录跑 `pnpm test:remote unit --changed` 和 `pnpm typecheck`，按 `kb/docs/reliability-checklist.md` 对一遍命中的项，总结固定三行（验证、核对、没验证）。

## 三、你正在这个 Coordinator 的页面上，提问和回复就不推（Q204）

> 用户 2026-12-18 答 Q204：「做，让提问和回复先等几秒」。一个 Task（T113），在 T98 提交之后做，做完删掉 KI-188。这一部分自成一段：PRD 和 Tech Design 都在下面。

### 背景

「二」做完，「这个 Coordinator 的全部手机推送」那 436 条里只少再通知的 62 条。剩下的大头是提问和回复：提问 135 条里 102 条、Coordinator 的回复 153 条全部、Worker 的回复 49 条里 47 条，发生在你自己在这个 Coordinator 里输入后的 5 分钟内。现在推送不看你在不在：记下通知的那个事务一提交就发。

以前定过不做「有人开着页面就不发」（`kb/plans/coordinator/http-and-push.md`「不做的事」、D239），理由是开着的页面不等于有人看：后台开着的笔记本、锁着屏的手机都连着推送，会把通知吞掉。这次不看页面开没开，看页面上有没有人的操作，而且必须是通知之后的操作。

库里量得到「说话和答题」，量不到「人在不在页面前」，所以这一部分能挡掉多少，发布前估不准：上限是提问和回复一共 337 条里人确实在页面上的那些。发布后从通知了结的原因里数（实施步骤最后一条）。

### 目标

你正在这个 Coordinator 的页面上操作时，它的提问和回复不再推送；你不在，或者页面只是开着，照样推，最多晚 60 秒。

### 功能与交互

**什么算「你在这个 Coordinator 这里有动作」：**

- 在它的工作页上动了一下：移动或点击鼠标、按键、滚轮、触摸，而且这时页面在前台、窗口有焦点。桌面和手机布局都算。页面自己滚动、内容自己刷新不算。
- 在它里面说了一句话（对 Coordinator、对 Worker、在 Worker 的会话里都算；取消的不算）或答了题，不管从哪个浏览器或命令行。
- 不算：页面只是开着；已读位置自己往前走；在别的 Coordinator、Deck、首页上的操作。

**规则。** 只管两种通知：提了一组 Question、回复了你（Coordinator 的和 Worker 的都是）。记下通知的时刻记作 T。

1. 每条先等 5 秒。
2. T 之后你有过动作：不推，这条通知了结为「看到了」。等的那 5 秒里回来动一下也算。
3. 满 5 秒时，T 之前 60 秒内你没有过动作：当你不在，推。
4. T 之前 60 秒内有过动作：接着等你，最多等到 T 之后 60 秒。这期间你动了就不推；到点还没动就推。

| 情况 | 什么时候推 |
|---|---|
| 你不在这个页面上：页面关着、在后台、窗口没焦点，或者开着但一分钟以上没碰 | T 之后 5 秒 |
| 你刚才还在（一分钟内动过），通知到了之后没再碰 | T 之后 60 秒 |
| 通知到了之后你动过 | 不推 |

**不推之后还有什么：**

- 题没答：再通知照常来。它的计时把页面上的动作也算作「你刚有动作」（「二」的第 11 条）：你最后一次动作之后 10 分钟题还没答，来第一条再通知。你一直在页面上活动，就一直不来。
- 事情停下来的那条回复：手机首页「等你处理」里那一条还在，直到真的读到。已读位置的规则不变，比这里严（要内容实际画在可见区域里）。
- 回你话的普通回复：没有第二次推送。它不推的前提是它记下之后你在这个页面上动过。

**不变的：**

- 挡住进展的 Flag、Coordinator 停下要你处理：不等，立刻推。必须马上让你知道的事走这两种。
- Question 的再通知：不等。它记下的时候你已经至少一个间隔没有动作。
- 推送的内容、在通知栏里的位置、点开去哪都不变；已经弹出的通知不收回。
- 已读位置、手机首页的「等你处理」不变。

**你真的离开了，怎么保证收得到：**

- 走了之后才到的通知：T 之后没有你的操作，最迟 60 秒推出去（一分钟内没碰过页面的是 5 秒）。
- 页面开在大屏上没人看：没有操作，按「不在」算，5 秒。
- 通知记下后 Server 重启、设备断线：通知和你最后一次动作的时刻都在库里，恢复后照同样的规则判断，过了时限的直接推。
- 会漏的只有一种：通知到了之后你动了一下鼠标或按了一个键就切走了。那一刻页面在前台、有焦点，按看到算。题有再通知兜底，回复没有。

### 不做的事

- **不用已读位置判断「看到了」。** 提问的卡片不参与已读位置，Worker 的回复不在 Thread 里，手机上 Thread 被面板盖住时不记已读；拿它判断，大部分提问还是会推出去。代价见风险 12。
- **不分设备。** 有动作就所有订阅都不推，不做「电脑上在就只不推手机」。
- **不跨 Coordinator。** 在别的 Coordinator、Deck、首页上操作，不算在这个 Coordinator。
- **不动 Flag、Coordinator 停下、Question 的再通知这三种的时机。**
- **不加界面上的开关和说明。** 三个时间可以用 Server 的环境变量改（Tech Design 决定 20）。
- **不收回已经弹出的通知，不改推送的内容。**

### 验收标准

18. 记下一条回复或提问的通知，之前 60 秒内没有任何动作：满 5 秒发出，之前不发。
19. 之前 60 秒内有过动作，之后没有：T 之后 60 秒发出，之前不发。
20. T 之后有页面上的动作（之前有没有都一样）：不发，了结为「看到了」。
21. T 之后说了一句话或答了题：同上。引出这条回复的那句话在 T 之前，不算。
22. 挡住进展的 Flag、Coordinator 停下、Question 的再通知：记下就发，和现在一样。
23. 页面在前台、有焦点时，一次操作最迟 15 秒内报给 Server，带着这次操作离现在多久；在后台、没焦点、没有操作时不报。
24. 题的通知没发（看到了），之后没人理：最后一次动作之后 10 分钟记一条再通知。
25. 等的时候 Server 重启：恢复后过了时限的发出，没过的接着等。
26. 等的时候那件事不成立了（题答了或取消了、Coordinator end 了）：不发，和现在一样。
27. 已经开始发、还在重试的通知：不因为晚到的上报回到等待。
28. 升级时库里没了结的旧通知：照新规则判断，过了时限的直接发。

**发布后要你看的：**

- **C. 挡掉了多少。** 发布三天后数一次：提问和回复的通知里了结为「看到了」的占多少，有没有哪一条你其实没看到。数出来再定 5 秒和两个 60 秒要不要调。

### 方案

页面在有操作时调一个新接口，报「我最后一次操作是多少毫秒以前」。Server 换算成时刻，记在这个用户、这个 Coordinator 的那一行上（`crd_read_marks.active_at`）。Coordinator 包判断「这条通知还作不作数」（`notices.check`）时加上上面的规则，多两种回答：`hold`（还在等）和 `seen`（看到了，了结）。Server 的投递（`coordinator-notices.ts`）每秒扫一遍没了结的通知，遇到 `hold` 什么都不做。

```
只对 event 是 question、reply 的通知；别的照旧
先照旧判断：Coordinator 不是 open、那件事不成立 → obsolete；过了期限 → expired
t     = 通知的 created_at
acted = 用户在这个 Coordinator 里最近一次动作的时刻：各用户 crd_read_marks.active_at 里最晚的，
        和最近一条 user.message / user.answer（取消的不算）的时刻，取较晚的；都没有就是没有
acted > t                                      → seen
now < t + noticeGraceMs                        → hold
acted 没有，或 acted < t − noticePresenceMs    → live
now < t + noticeConfirmMs                      → hold
否则                                            → live
```

关键决定（接着「二」编号）：

14. **在场的信号是页面上的输入事件**，不是「页面开着」（D239 否掉的就是那一种），也不是已读位置。事件的清单沿用 Web 已有的「人在」定义（`apps/web/src/lib/user-presence.ts` 的 `DONE`：有位移的 `pointermove`、`pointerdown`、`keydown`、`wheel`、`touchstart`，不含 `scroll`），条件是页面可见而且窗口有焦点。
15. **分两段等。** 只等 5 秒就判断，人得在 5 秒内动一下才挡得住，挡不住几条；一律等 60 秒，人不在时每条都晚一分钟。所以用「通知之前一分钟内有没有动作」分流：没有的 5 秒就推，有的才等满 60 秒。
16. **「看到了」必须是通知之后的动作。** 之前的动作只说明刚才在。所以刚走开的人最迟 60 秒收到，这是「真的离开了还能收到」的保证。
17. **页面报「距离上次操作多少毫秒」，不报时刻**：两边的钟可能不一样。Server 用自己的现在减去它。上报节流到 15 秒一次，被节流掉的操作在 15 秒到时补报一次，所以带着这个数才算得准。
18. **记在库里，不放内存。** 包里的规则和再通知的时钟都要读它；重启不丢；用假时钟就能测全。
19. **新开一个接口，不塞进「报已读」。** 报已读要带 `seq`、只在读到新内容时才报；在场是另一件事。
20. **三个时间是包的阈值**：`noticeGraceMs` 5 秒、`noticePresenceMs` 60 秒、`noticeConfirmMs` 60 秒，和别的时钟阈值一样能用 `VIBENCH_COORDINATOR_LIMITS` 改；`noticeGraceMs` 可以是 0（不等）。两个 60 秒取自 Web 现有的 `PRESENCE_MS`。
21. **了结原因加一种 `seen`**，不并进 `obsolete`：发布后能从库里数出挡掉了多少。
22. **和再通知（T98）的衔接只有一处**：`clocks/questions.ts` 里「用户最近一次动作」再加上 `active_at`。新提问照旧把间隔归零，即使那条 `question` 没推出去；`question_reminder` 不走等待。
23. **说话和答题也算动作。** 它们多半伴随着页面上的操作，单算一遍是为了不依赖上报的那 15 秒，也让命令行来的话算数。
24. **已经有投递行的通知不回到 `hold`。** 一条开始发了的通知，晚到的上报只可能让它了结为 `seen`（不再重试），不会让它停下来等。
25. **动了哪些既有决定。**
    - D239「不做『有人开着页面就不发』」：这一句不动，页面只是开着照样推。`kb/plans/coordinator/http-and-push.md`「不做的事」里跟着它的那句「要做也是让在前台的页面自己报上来」，这次做了，报的是操作，不是「在前台」。
    - 「提问和回复记下就发」改成先等 5 秒、最多等 60 秒。D239 的另一半「一件事落库一次、尽力投递、可能重复」不动：通知照旧在事务里记下，只是多了「看到了」这一种了结。
    - 「二」的规则（D305 改过的那部分）不动，只多读一个时刻（决定 22）。「一」不受影响。

### 数据变动

`crd_read_marks` 加一列 `active_at`（text，可空）：这个用户在这个 Coordinator 的页面上最近一次操作的时刻，只往后走。一条迁移（`ALTER TABLE … ADD`，不回填），照 `apps/server/AGENTS.md`「迁移」对拷贝生成。还没有这一行（用户在这个 Coordinator 从没报过已读）时不记：不另建一行，免得已读位置从「没有」变成 0。这时页面上的动作不算数，说话和答题照样算，所以一个新 Coordinator 的头一两条回复可能在 60 秒后照推；读到第一条内容之后就有这一行了。

`crd_notices.settled_as` 多一种取值 `seen`。

### 接口变动

- 新接口 `PUT /api/coordinators/:id/presence`（名字实现时对一遍术语表，可以调），请求体 `{ idleMs }`（非负整数，超过十分钟的拒绝），返回空对象；Coordinator 不存在是 404。类型在 `packages/http/src/coordinators.ts`（单独提交）。
- `API_VERSION` 加一（T98 之后的值再加一），同步 `apps/server/src/http/api-contract.ts`，根目录 `pnpm api:contract --record --base HEAD`。
- Coordinator 包：`markActive(id, user, at)`；`notices.check` 的返回多 `hold`、`seen`；`NoticeSettlement` 多 `seen`；host 的阈值多三个。
- 推送的内容、topic、tag 都不变。

### 风险与待定

11. **动一下就切走会被当成看到**（「功能与交互」最后一条）。接受；题有再通知兜底。
12. **你在页面上，但那条内容不在眼前**（Thread 翻在上面、被答题层或 Worker 的会话盖着）：也算看到。靠页面自己的标记（「等你回答」、跳到最新）；题有再通知，停下来的回复留在手机首页。
13. **每条提问和回复晚 5 秒，刚离开时晚 60 秒。** 这是换来的代价，三个数都能调。
14. **效果发布前估不出**，见验收标准 C。
15. **页面多了一种请求**：有操作时每 15 秒最多一个，没有操作时没有；托管页面的走隧道和中转。
16. **命令行替用户说的话也算用户的动作。** 自动化连着往一个 Coordinator 说话时，它的回复会被当成看到。现在没有这种用法，记一笔。
17. **现有「记下就发」的断言要跟着改**（`apps/server/test/coordinator-notices.test.ts` 一带；`apps/e2e` 里没有等这种通知的检查）。不放宽它们原本要验的事：要么把时钟推过 5 秒，要么在那个用例里把 `noticeGraceMs` 设成 0。
18. **`API_VERSION`、迁移目录是全仓库共用的**，和 T98 以及别的 Worker 先后提交，规矩同风险 9。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- 记通知：`packages/coordinator/src/store.ts` 的 `recordNotice`，在让那件事成立的事务里写一行。`reply` 在 `control/delivery.ts`（回了用户的话、或回完事情都停了）和 `events.ts` 的 `recordWorkerReply`（Worker 回了用户在它会话里说的话）；`question` 在 `ask_user` 的事务里。
- 还作不作数：`src/notices.ts` 的 `checkNotice`，回答 `live`、`obsolete`、`expired`。
- 投递：`apps/server/src/domain/coordinator-notices.ts`。包的 `onChange` 之后和 Server 每秒的 tick 各扫一遍没了结的通知；`handle` 先 `check`，`live` 就给当时每个订阅建一行投递并发送，没有订阅了结为 `no_targets`。
- 人在不在：Web 有 `lib/user-presence.ts`（页面可见、窗口有焦点、60 秒内有过输入事件），现在只用来决定桌面报不报已读位置（`features/coordinator/use-desktop-reading.ts`），不报给 Server。
- 已读位置：`PUT /api/coordinators/:id/read` → `store.ts` 的 `markRead` → `crd_read_marks`（每个用户每个 Coordinator 一行：`seq`、`updated_at`）。T98 的再通知时钟读它的 `updated_at`。
- 阈值：`packages/coordinator/src/host.ts` 的 `DEFAULTS` 和 `context.ts` 的校验；Server 先在 `apps/server/src/config.ts` 用严格白名单校验 `VIBENCH_COORDINATOR_LIMITS` 再传给包，所以新增三个阈值时也要同步白名单和 `test/coordinator-limits.test.ts`。

### 逻辑变动

| 路径 | 改什么 |
|---|---|
| `packages/http/src/coordinators.ts` | 新接口的请求类型。**单独提交** |
| `packages/connection/src/version.ts`、指纹文件 | `API_VERSION` 加一 |
| `packages/coordinator/src/schema.ts`、`apps/server/drizzle/` | `crd_read_marks.active_at`；一条迁移 |
| `packages/coordinator/src/store.ts`、`index.ts` | `markActive`：只改已有的行，只往后走 |
| `packages/coordinator/src/host.ts`、`context.ts` | 三个阈值和校验（`noticeGraceMs` 可以是 0） |
| `packages/coordinator/src/types.ts` | `NoticeSettlement` 加 `seen` |
| `packages/coordinator/src/notices.ts` | `checkNotice` 按「方案」的规则多回答 `hold`、`seen`；「用户最近一次动作」写成一个读取，给下一行共用 |
| `packages/coordinator/src/clocks/questions.ts` | 「用户最近一次动作」加上 `active_at`（决定 22），别的不动 |
| `apps/server/src/http/app.ts`、`schemas.ts`、`api-contract.ts`、`domain/coordinators.ts` | 新接口：校验、换算成时刻、调包 |
| `apps/server/src/domain/coordinator-notices.ts` | `handle`：`hold` 直接返回，`seen` 了结；已经有投递行的不回到 `hold`（决定 24） |
| `apps/web/src/lib/user-presence.ts` | 上报的节奏写成纯函数：离上次上报满 15 秒就马上报，不满的到 15 秒补报，带 `idleMs`；不可见、没焦点、没有操作不报 |
| `apps/web/src/features/coordinator/` 新的一个 hook，挂在 `CoordinatorWorkPage.tsx`（桌面和手机布局都经过它） | 听输入事件、按上一行的节奏调接口；推送通道断着、版本闸门关着时不报；失败不重试，等下一次 |
| `apps/web/src/lib/api/client.ts`、`lib/coordinator-sync.ts`、`src/storybook/fake-server/coordinators.ts` | 接口封装；假 Server 接住这个请求 |
| 各包的 `test/` | 见「测试与验证」 |
| `packages/coordinator/AGENTS.md`、`kb/docs/server-api.md`、`kb/docs/server-internals.md`、`kb/docs/web/notifications.md`、`kb/docs/web/data.md`、`kb/docs/glossary.md`（「通知了结」）、`kb/docs/coordinator/AGENTS.md`（接着编号记一条，写明它取代 D239 的哪一句） | 跟着改 |
| `kb/known-issues.md` | 删掉 KI-188，改那一节开头的计数 |
| `kb/next-up.md` | 加一条：发布三天后数 `settled_as`（验收标准 C） |

不动：`apps/web/src/lib/push-notice.ts` 和 `sw/`（推送的显示）、Thread 和「排着」、已读位置的规则（`use-thread-read.ts`、`use-desktop-reading.ts`、`use-mobile-reading.ts` 的上报条件）、工作报告相关文件、`landing-design/`、`packages/protocol`、`packages/sessions`、`apps/dispatcher`、Flag 和 Coordinator 停下的通知。

和 T98 共用的文件：`packages/coordinator/src/{notices.ts,types.ts,clocks/questions.ts}`、`apps/server/src/domain/coordinator-notices.ts`、`apps/server/src/http/api-contract.ts`、`packages/connection/src/version.ts` 和指纹文件、`packages/coordinator/test/{notices,notices.property,question-clock}.test.ts`、`apps/server/test/coordinator-notices.test.ts`、`kb/docs/{server-api,glossary}.md`、`kb/docs/web/notifications.md`、`packages/coordinator/AGENTS.md`、`kb/known-issues.md`。所以在 T98 提交之后才开始。

### 实施步骤

**Task 三（T113，依赖 T98）。** 不拆成两个：只做 Server 一半就发布的话，页面不上报，刚说过话的人每条回复都要白等 60 秒。

- [x] 改 `packages/http` 的类型和 `API_VERSION`，单独提交，说明里写原因
- [x] `packages/coordinator/test/notices.test.ts`、`notices.property.test.ts` 写验收标准 18 到 22、26、28 的用例，`question-clock.test.ts` 写 24，看它们失败
- [x] 加列和迁移（对拷贝生成），改 `store.ts`、`host.ts`、`context.ts`、`types.ts`、`notices.ts`、`clocks/questions.ts`，用例通过
- [x] `apps/server/test/coordinator-notices.test.ts` 写 18 到 20、25、27 的用例，`coordinator-api.test.ts` 写新接口的用例，看它们失败；改 Server，根目录 `pnpm api:contract --record --base HEAD`；把原来「记下就发」的断言按风险 17 改
- [x] `apps/web/test/user-presence.test.ts` 写 23 的用例，看它失败；改 Web 和假 Server
- [x] 改「逻辑变动」表里列的文档，删 KI-188，加 `kb/next-up.md` 的那一条
- [x] 按「测试与验证」在真实的页面上走 N1 到 N4

### 测试与验证

都用假时钟。新写的用例要先见它失败一次。

| 验收标准 | 用例 |
|---|---|
| 18、19、20、21 | `packages/coordinator/test/notices.test.ts`：对 `reply`（`answer`、`settled`、`worker` 各一）和 `question`，在 T 前后不同时刻用 `markActive`、`say`、`answerGroup` 造动作，核对 `check` 在 T+4 秒、T+5 秒、T+59 秒、T+60 秒各回答什么；引出回复的那句话不算 T 之后的动作；取消的话不算 |
| 22 | 同一个文件：`flag`、`router_stopped`、`question_reminder` 任何时候都不回答 `hold`、`seen` |
| 规则本身 | `notices.property.test.ts`（fixed seed）：任意的动作时刻和查看时刻。T+`noticeGraceMs` 之前从不 `live`；T+`noticeConfirmMs` 起从不 `hold`；回答 `seen` 当且仅当此刻之前有一次晚于 T 的动作；另三种 `event` 从不 `hold`、`seen` |
| 24 | `question-clock.test.ts`：`markActive` 之后，下一条再通知从那一刻起等一个当前的间隔；`question` 了结为 `seen` 之后间隔照样从提问归零 |
| 26、28 | `notices.test.ts`：等的时候题答了、Coordinator end 了是 `obsolete`；`created_at` 很早的旧通知按现在判断 |
| 阈值 | `packages/coordinator` 里校验阈值的测试：三个新的，`noticeGraceMs` 是 0 可以 |
| 18 到 20、25、27 | `apps/server/test/coordinator-notices.test.ts`：`hold` 时没有投递行、没有发送；到点发出；`seen` 了结且不发；`halt` 再 `resume`（当作重启）之后照规则；有投递行、还在重试时来了上报，不回到等待 |
| 新接口 | `apps/server/test/coordinator-api.test.ts`：`idleMs` 换算成时刻、只往后走；负数、小数、超过十分钟的是 400；没有这个 Coordinator 是 404；没有已读那一行时不报错、什么都不记 |
| 迁移 | 照 `apps/server/AGENTS.md`「迁移」对 `data/dev.sqlite` 的拷贝演练一次（`pnpm migration:drill`） |
| 23 | `apps/web/test/user-presence.test.ts`：离上次上报满 15 秒的操作马上报；不满的到 15 秒补报一次，`idleMs` 是那次操作离补报时多久；不可见、没焦点时不报；没有新操作不报。`apps/web/test/coordinator-fake-contract.test.ts` 加新接口的样例 |

在真实的页面上（`apps/e2e` 的 `pnpm stack`，Router 和 Worker 用 Sonnet，`VIBENCH_COORDINATOR_LIMITS='{"questionRemindMs":60000}'`，三个新阈值用默认值；先读 `kb/docs/verification.md`、`kb/docs/stack.md`，用完 `stack down`）。stack 上没有推送的订阅，所以「到了该发的时候」在 `crd_notices` 里是了结为 `no_targets`，「挡掉了」是 `seen`；证据是每行的 `created_at`、`settled_at`、`settled_as`。无头窗口一直算有焦点，所以「人不在」只能用「不操作」或「不开页面」来做；「动作」用点击或按键。

- **N1 人在**：开着这个 Coordinator 的工作页，对它说一句话，回复出现后 10 秒内在页面上点一下。这条 `reply` 了结为 `seen`。（先确认 `crd_read_marks` 里已经有这个用户的一行：你那句话显示出来、页面报过已读就有。）
- **N2 刚走**：说一句话之后不再碰页面。回复在 60 秒内到的话，这条 `reply` 在 `created_at` 之后约 60 秒了结为 `no_targets`，之前一直没了结。回复到得比 60 秒晚就是 N3 的情况，换一句更短的话重做。
- **N3 不在**：请它开一个 Worker 做一件两分钟以上的事、做完向你提一个问题，发完就不碰页面。那条 `question` 在 `created_at` 之后约 5 秒了结为 `no_targets`。
- **N4 在场的提问和再通知**：同 N3，但 Worker 快做完时开始每隔二十秒在页面上点一下，问题出现后再点一次就停手。那条 `question` 了结为 `seen`；最后一次点击之后约一分钟出现一行 `question_reminder`。

收尾在根目录跑 `pnpm test:remote unit --changed` 和 `pnpm typecheck`，按 `kb/docs/reliability-checklist.md` 对一遍命中的项，总结固定三行。手机上的实际效果不在 stack 上验，发布后由用户按验收标准 C 看。
