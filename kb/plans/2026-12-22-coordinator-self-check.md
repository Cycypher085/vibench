---
created: 2026-12-22
tags:
  - coordinator
  - router
  - clock
  - task
  - flag
---

# Coordinator 定期自检：每个 Task 单独计时，Flag 按工作时段另查

**状态**：定稿，用户已批准（Q330，E:5553）。来自 #135（T247）。前两版按「Coordinator 安静了多久」触发，用户否了这个方向（D41），第 3 版整份重写；这一版加上批准时的答复和「阈值可配置」的要求。实施分两个 Task 先后做，见「实施步骤」。两部分（T250、T251）都已完成，还没上线；实施中改动的细节见「第一部分实施时改动的细节」「第二部分实施时改动的细节」。

相关规划：[空闲提醒只在 Worker 手上没有 Task 时叫醒 Router](2026-12-18-idle-reminder.md)（D65，已上线）；[Worker 等后台任务太久](2026-12-22-background-wait-check.md)（T242、T243、T244 都已合入）。

文中「Router」指 Coordinator 里做调度的那个会话，界面上一律写 Coordinator。

## 决定

要解决的问题（用户，E:5452）：Coordinator 长期运行时注意力会分散，只顾着推进最新的 Task，忘了别的。自检要让它始终盯着重要的事，不丢掉对全局的掌控。Coordinator 在工作，不代表每件事都照顾到了。

### 用户已定

- **按每个 Task 单独计时，不看 Coordinator 空闲多久**（D41）。Task 没完成、没有相关的 Worker 在工作、停留到阈值，系统往 Thread 推一条记录让 Router 回顾。
- **查到东西才叫 Router**（Q315）。清单是空的不打扰。
- **阈值 20 分钟**（Q325）。
- **什么算挡住 Task**（D41、Q326）：关联了它的、挡住工作的 Flag；等用户答的 Question；点了它名字的、没到点的提醒。被挡住的 Task 不查。
- **挡住工作的 Flag 必须写明对应的 Task**（D41、Q327）。不挡工作的 Flag 不要求。
- **Flag 另用一套检查，按工作节奏**（D41、Q328）：工作时段内 3 小时一次，非工作时段不查。
- **这次把工作时段做出来**（Q328）：在 Coordinator 的配置文件里改，默认 9 点到 23 点，其中 13 点到 15 点休息。
- **静音**（E:5466）：Router 看过后认为这个 Task 一段时间没人做是正常的，可以调用一个工具让系统在它指定的时长内不再查这个 Task。检查记录里写明这个工具。
- **有依赖没做完的 Task 不查**（E:5466）。前面的在做，后面排队是正常的；前面的没在做，该查的是前面的。

- **Task 的检查在非工作时段照常跑**（Q331）。Coordinator 夜里也在干活，忘事正是在没人看的时候；检查引起的回复不发通知。
- **Flag 也能静音，用同一个工具**（Q332）。
- **静音有上限**（Q333）：Task 最长 24 小时，Flag 最长 7 天，超过按上限算。
- **阈值放进 Coordinator 的配置文件**（E:5553）：Task 多久没人做就提醒（默认 20 分钟）必须可配置，其他阈值看需要。放哪几个见下一节。

### 哪些阈值放进配置文件

用户让我判断。放进去的是这份方案新加的、用户亲自定过数的四个，加上工作时段：

| 配置项 | 默认 | 管什么 |
|---|---|---|
| `work_hours` | 9 点到 13 点、15 点到 23 点 | Flag 的检查只在这些时段进行 |
| `checks.task_after` | 20 分钟 | 一个 Task 没人做多久提醒 Router。再提的间隔从它加倍 |
| `checks.flag_every` | 3 小时 | 工作时段内隔多久看一遍 Flag |
| `checks.mute_task_max` | 24 小时 | Task 一次静音最长多久 |
| `checks.mute_flag_max` | 7 天 | Flag 一次静音最长多久 |

没放进去的：

- **再提间隔的上限**（24 小时）和**等待检查没人应的 15 分钟**：跟着上面的项走就够，单独调的理由很少。
- **已有时钟的阈值**（停滞 12 和 60 分钟、空闲 10 分钟、全局静默 8 分钟、后台任务的等待检查 20 和 30 分钟、Question 再通知 10 分钟）：这次不动。其中等待检查的 30 分钟和会话缓存的寿命绑在一起，调大了每次检查都要重读全部上下文，不适合随手改。以后要开放哪个，照 `checks` 这一节的做法加一项，改动很小。

Router 不能用 `set_preference` 改这几项：被检查的一方不该能放宽自己的检查。只有用户改配置文件才生效。

### 随 A119-3 一并批准的几处理解

- **「3 小时一次」**：每 3 个工作小时最多给 Router 一条 Flag 记录，列出这段时间里没人更新过的 Flag。都更新过或都静音了就不发（和 Q315 一致）。按默认时段一天最多 4 条。
- **关联的 Task 都结束了、Flag 还开着的**：不另设更快的线，下一次 Flag 检查时列出来并标明这一点，即使它 3 小时内更新过。
- **提过之后 Router 既没处理也没静音**：这个 Task 间隔加倍再提（20、40、80 分钟……最长 24 小时）。Task 有了变化就从头算。
- **上级 Task**：有没做完的下级 Task 时不查上级，查下级，和依赖同样处理。
- **工作时段的时区**：按运行 Server 的那台机器的时区。每天同一套时段，不分工作日和周末。
- **这次工作时段只管 Flag 的检查**。通知、提醒等别的功能不动。

### 这一版和已有规则的关系

- **部分推翻 D65。** 12-18 定的是「Worker 空闲、手上还有 Task」只在页面显示，不叫 Router，因为当时 10 分钟就叫，69% 只换来一句「它在等，我留着」。现在 20 分钟后会叫，区别是：被 Flag、Question、提醒挡住的不叫，有依赖的不叫，Router 可以静音。页面上 10 分钟的「空闲」记录不变。
- **全局静默不动**（球哪儿都不在，8 分钟就叫）。只加一条：静音中的 Task 也算有人拿着，否则 Router 刚静音完，全局静默又来叫。
- **等待检查留下的缺口顺带补上**：Worker 在等后台任务时本来不查它的 Task；但系统的等待检查发出 15 分钟它还没开回合，就照查。

## PRD

### 背景

现有的时钟里，和这件事有关的两条之间有个空当：

- **空闲的提醒**：Worker 空闲满 10 分钟记一条。手上还有 Task 的只在页面上显示，Router 看不到（D65）。
- **全局静默**：还有没做完的 Task、但球哪儿都不在，满 8 分钟叫醒 Router。只要整个 Coordinator 里有一个 Worker 在工作、一道待答的 Question、一个挡住工作的 Flag 或一个没到点的提醒，就算球在某处。

所以别处有事在走时，一个 Task 可以一直停着没人管。Flag 则完全没有人回头看。

用 live 的数据核对（只读，脚本和输出在 `tmp/2026-12-22-coordinator-self-check/`）：

| 查的是什么 | 结果 |
|---|---|
| 12-18 以来「空闲、手上有 Task」的页面记录 | 121 条，7 个 Coordinator。57 条空闲超过 30 分钟，14 条超过 3 小时 |
| 这 57 条里，当时 Coordinator 别处有 Question、挡住工作的 Flag 或提醒 | 54 条，所以全局静默一次也没为它们响过 |
| 最忙的 Coordinator 多久安静一次 | 3.1 天里只有 27 段超过 30 分钟的安静。按安静触发的话，白天忙的时候一次都不会查 |
| 开着的 Coordinator 里未关闭的 Flag | 19 个。6 个已经开了 3 天以上（5 个是 6 到 7 天），其中 5 个 4 天以上没人更新；8 个关联的 Task 已经全部完成 |
| 已关闭的 Flag 开了多久 | 46 个里 28 个在 1 小时内关掉。留下来的多半是忘了 |
| Flag 有没有关联 Task | 开着的 5 个挡住工作的 Flag 里有 1 个没关联任何 Task；Router 自己提的 Question 都不带关联（1029 道里 559 道为空） |

逐个读了最长的十几段空闲，没有发现丢了活的。停着的原因是：事情其实做完了但 Task 还挂着（例：交回后在 `submitted` 停了 27 小时）；在等一件没留记号的事（例：Router 说「先留着」，9 小时后 Worker 还在）；在等用户但系统看不出来；在等另一个 Worker。

### 目标

- 每个轮到它的 Task，要么有人在做，要么等的东西记在系统看得见的地方，要么 Router 明确说过「这段时间不用管」。三样都没有满 20 分钟，Router 会被提醒，不管它当时在忙什么。
- 开着的 Flag 在工作时段定期有人回头看：过期的关掉，变了的更新。
- 不制造无效信息：被挡住的、排队等依赖的、静音的都不提，清单为空不叫。

### 功能与交互

#### Task 的检查

一个 Task 同时满足下面几条才计时：

- 没做完（`todo`、`doing`、`submitted`）；
- 它依赖的 Task 都已完成，也没有没做完的下级 Task；
- 分派到它的 Worker 都不在工作：不在回合中，不在等后台任务，没有在等用户答它提的题，用户没在和它直接对话；
- 没有关联了它的、挡住工作的 Flag，没有关联了它的待答 Question，没有正文里写了它编号的、没到点的提醒；
- 没有被静音。

计时从最后一次有人管它算起：它的 Worker 停下来、Task 换状态、最后一个依赖完成、挡住它的东西解除、静音到期，取最晚的。满 20 分钟，系统写一条记录给 Router。Router 空着就叫醒，在忙就排进它的下一批。同一时刻到点的几个 Task 合成一条。

记录的样子（示意，名字和时间是举例）：

```
Task check: nobody is working on these unfinished Tasks and nothing open blocks them.
- T201 (doing) · tailscale-direct-discuss has been idle · 20 minutes
- T238 (submitted) · no active Worker holds it · 40 minutes · raised before
- T29 (todo) · its dependencies are done · not assigned · 20 minutes
If a Task is expected to wait, call mute_check with the Task, how long and why.
```

Router 可以怎么处理：

| 情况 | 它做什么 | 之后 |
|---|---|---|
| 其实做完了 | 标 `done`，归档 Worker | 不再查 |
| 该做没做 | 分派、验收或给 Worker 发话 | Worker 开了回合，重新计时 |
| 等用户决定或动手 | 提 Question，或开挡住工作的 Flag 并写明这个 Task | 被挡住，不查 |
| 等某个时间点再看 | 留一个写明 Task 编号的提醒 | 到点前不查，到点叫它 |
| 等着是正常的，不用再叫 | 静音，写明多久和原因 | 到期前不查 |
| 什么都没做 | | 间隔加倍后再提 |

Router 的提示词里加一段规则，大意是：检查列出的是没人在做的 Task，逐个回顾；该推进的推进，等用户的提 Question 或开 Flag，等着是正常的就静音；不为了检查把问过用户的事再问一遍。

#### 静音

新工具 `mute_check`，只有 Router 能用：指定一个 Task 或 Flag、时长和原因。Task 最长 24 小时，Flag 最长 7 天，超过按上限算，回执里写明实际到什么时候。

- 到期自动失效。Task 换了状态、它的 Worker 又开了回合，或 Flag 被更新、关闭，静音提前失效。
- 再调一次覆盖上一次，时长填 0 是取消。
- 页面上 Task 和 Flag 的详情里显示一行「检查已静音到 12 月 23 日 18:00：<原因>」，让用户知道为什么它没被查。Thread 上有 Router 调用工具的记录。

#### 挡住工作的 Flag 必须写明 Task

`open_flag` 开挡住工作的 Flag，或 `update_flag` 把一个 Flag 改成挡住工作的，关联里没有 Task 就拒绝，提示写明它挡的是哪个 Task。已经开着的旧 Flag 不改，它们只是挡不住任何 Task 的检查。

Router 自己提的 Question 现在不带关联。系统自动把它关联到这一轮正在处理的那些 Worker 条目，这些 Worker 手上的 Task 就算被这道题挡住。Router 不用多做事。

#### Flag 的检查

只在工作时段进行。距上一次看累计满 3 个工作小时（那一次写没写记录都算），系统再看一遍开着的 Flag，把下面两种列进一条记录给 Router：

- 最近 3 个工作小时没有更新过的；
- 关联的 Task 已经全部完成或丢弃的。

静音的不列，都不符合就不写记录。因为是每 3 个工作小时看一次，一个 Flag 从最后更新到被列出是 3 到 6 个工作小时。记录的样子（示意）：

```
Flag check: each of these open Flags has gone 3 hours of working time without an update, or names only finished Tasks.
- F15 · open for 5 hours · never updated · every Task it names is finished (T209 done)
- F6 · open for 6 days · last updated 5 days ago
Close a Flag that no longer holds or update its current state. If it is expected to stay as it is, call mute_check with the Flag, how long and why.
```

Router 关掉过期的、改写现状变了的（改写后重新计时）、静音本来就要等的。

#### 配置：工作时段和阈值

Coordinator 的配置文件（项目的 `.agents/coordinator.yaml`，没有就用主机的 `~/.agents/coordinator.yaml`）加两项：

```yaml
coordinator:
  work_hours: ["09:00-13:00", "15:00-23:00"]
  checks:
    task_after: 20m      # 一个 Task 没人做多久提醒
    flag_every: 3h       # 工作时段内隔多久看一遍 Flag
    mute_task_max: 24h   # Task 一次静音最长多久
    mute_flag_max: 7d    # Flag 一次静音最长多久
```

- 时长写成数字加单位：`m` 分钟、`h` 小时、`d` 天。
- 不写的项用上面的默认值。`work_hours` 写成空列表表示全天都不算工作时段，Flag 的检查就不跑。
- 写错了（格式不对、`task_after` 小于 5 分钟等）：和配置文件里别的项写错一样处理，照现有规则这份文件整份不用，问题列在配置的诊断里。
- 和其他配置一样，开着的 Coordinator 要重新读取配置才生效。重新读取后，正在计时的 Task 按新阈值算。
- Router 的 `set_preference` 不能改这两项。

#### 对用户

Thread 上多两种系统记录，例如「Task 检查：T201、T238 超过 20 分钟没人在做，已让 Coordinator 看一下」「Flag 检查：F15、F6 有 3 个工作小时没更新，已让 Coordinator 看一下」，后面跟着 Coordinator 的处理说明。都不发通知。

### 不做的事

- 不查等了很久的 Question：球在用户手里，已有再通知。
- 不判断用户是否在场。
- 不改页面上 10 分钟的「空闲」记录，不改停滞和等待检查的规则。全局静默只加「静音的 Task 算有人拿着」。
- 不记录「Task 在等另一个 Worker」这种关系。这种情况到点会被提一次，Router 留提醒或静音。
- 不处理脱离的子进程（KI-129，Q303 定了先不排）。这种情况下 Worker 显示为空闲，它的 Task 20 分钟后会被提到，但查不了那个进程。
- 工作时段这次只用于 Flag 的检查，不接到通知、提醒等别的功能上。
- 不给旧的 Flag、Question 补关联。

### 验收标准

1. Worker 空闲、手上有 `doing` 的 Task，Router 正忙着处理别的 Worker：满 20 分钟时 Thread 上有一条 Task 检查记录，列着这个 Task，随 Router 的下一批送到。
2. 同样的情况，但有关联了这个 Task 的挡住工作的 Flag、关联了它的待答 Question，或写了它编号的没到点的提醒：不提。解除后从解除的时刻重新计 20 分钟。
3. Task 依赖的 Task 没做完，或有没做完的下级 Task：不提。前一个 Task 没人做满 20 分钟时提的是前一个。
4. 分派到它的 Worker 在回合中、在等后台任务、在等用户答它的题、用户在和它直接对话：不提。
5. `submitted` 的 Task 的 Worker 已归档，`todo` 的 Task 依赖都完成了没人接：各满 20 分钟时提。
6. Router 对一个 Task 调用 `mute_check` 静音 2 小时：2 小时内不提；到期后仍没人做，再过 20 分钟提。期间 Task 换了状态或 Worker 开了回合，静音失效。
7. Router 什么都没做：下一次在 40 分钟后，再下一次 80 分钟后，最长 24 小时。Task 有了变化就回到 20 分钟。
8. 记录正文里有 `mute_check` 的用法。静音时长超过上限按上限算，回执里写明。
9. 开挡住工作的 Flag 不带 Task 被拒绝；带了就成功。不挡工作的 Flag 不带 Task 照常成功。
10. Router 在处理某个 Worker 交回的那一轮自己提了一道 Question：待答期间这个 Worker 手上的 Task 不提。
11. 工作时段内，距上一次看 Flag 累计满 3 个工作小时，有 Flag 已经满 3 个工作小时没更新：写一条 Flag 检查记录。所以一个 Flag 从最后更新到被列出是 3 到 6 个工作小时。13 点到 15 点、23 点到 9 点不看，这些时间也不计入 3 小时。
12. 关联的 Task 都结束了的 Flag，即使刚更新过，也列进下一条 Flag 记录并标明。
13. 所有开着的 Flag 这 3 个工作小时内都更新过或被静音：不写记录。
14. 配置文件里改了 `work_hours` 或 `checks` 的任一项并重新读取后，检查按新值：`task_after` 改成 10 分钟，Task 满 10 分钟就提，再提的间隔是 20、40 分钟；`mute_task_max` 改成 2 小时，静音 5 小时按 2 小时算。写错时这份文件照现有规则整份不用，问题列进配置的诊断。Router 用 `set_preference` 改这两项被拒绝。
15. 两种检查引起的 Router 回复都不产生通知。
16. 静音中的 Task 让全局静默认为有人拿着；静音到期后恢复。
17. Worker 在等后台任务、等待检查发出 15 分钟仍没有开回合：它的 Task 照查。

## Tech Design

### 方案

在 Coordinator 包的时钟里加两种：Task 的检查和 Flag 的检查。两者的判断各是一个纯函数，输入是这一轮已经读好的 Worker、Task、Flag、Question、提醒，输出是「现在列哪些、各自的新计数」；时钟只负责读数和写记录。Task 的计数和静音存在 Task 自己的行上，Flag 的静音存在 Flag 的行上，Flag 检查的节拍存在 Coordinator 的行上。工作时段是配置里的一项，算「两个时刻之间有多少工作时间」的函数单独放，以后别的功能可以用。

只用 Server 已有的数据，不动设备和协议。

### 数据变动

- `crd_tasks` 加四列：`check_count`、`check_at`（提过几次；上次提到它、静音它或取消静音的时刻，下次由它加间隔现算）、`check_muted_until`、`check_mute_reason`。
- `crd_flags` 加两列：`check_muted_until`、`check_mute_reason`。
- `crd_coordinators` 加一列 `flag_checked_at`（上一次看 Flag 的时刻，写没写记录都更新）。
- `crd_questions.links`：Router 自己提的题从此自动带上那一轮批次里 Worker 的条目。旧的不回填。
- Coordinator 的配置快照（`meta.preference`）多一项工作时段。

都不回填。要一次迁移，改之前读 `apps/server/AGENTS.md`「迁移」。

### 接口变动

- 两种新的系统记录 `task_check`、`flag_check`，都是 `act`。内容是清单：每项带编号、状态、没人管了多久、第几次提、Flag 是否「关联的 Task 都结束了」。
- Router 的新工具 `mute_check`：`{ id: 'T12' 或 'F3', minutes, reason }`。
- `open_flag`、`update_flag` 多一种拒绝：挡住工作的 Flag 没有关联 Task。
- `packages/http`：系统记录的两个新种类，Task 和 Flag 读取里加静音到什么时候和原因（一个字段 `checkMute: { until, reason } | null`），配置里加工作时段。`API_VERSION` 加一（第一部分是 180），同步 `apps/server/src/http/api-contract.ts` 并录指纹。
- 发给 Agent 的文字都在 `packages/prompts`：两种记录的正文、Router 提示词里的一段规则、`mute_check` 的工具说明和回执、新拒绝的文字。记录正文里写了工具的用法，这是用户定的（E:5466），和「时钟的系统记录只陈述事实」的旧规则不同，`kb/docs/agent-messages.md` 要同步改。
- 配置文件加 `coordinator.work_hours` 和 `coordinator.checks`（`task_after`、`flag_every`、`mute_task_max`、`mute_flag_max`），时长写成数字加 `m`、`h`、`d`。首次设置向导生成的配置文件模板里带上这两项的注释。`set_preference` 不接受这两项。
- Web：Thread 上两种记录的显示，Task 和 Flag 详情里的静音一行。
- 不改 Server 和 Dispatcher 之间的协议（停在 50），不改设备上的会话包。

### 风险与待定

- **叫醒的次数。** 按历史粗略回放（3.9 天，只算「空闲的 Worker 手上有 Task」这一类，Question 和提醒也算挡住，没有静音，Router 的做法照旧）：20 分钟的阈值会写 74 条记录，同期 Router 一共约 2000 个回合。这是上限的量级：有了静音和「挡住的 Flag 必须写 Task」之后应该更少，但这是推测。实施后回看一周，Router 什么都没做的记录超过一半就调提示词，再不行请用户调阈值。
- **Router 可能随手静音。** 静音比处理省事。上限（Task 24 小时、Flag 7 天）和页面上显示的原因是兜底；提示词写明静音只用于「等着是正常的」。
- **自动关联可能关联错。** Router 同一轮处理了两个 Worker 的交回、只为其中一个提问，另一个的 Task 也会被当成挡住，这道题答完才恢复。宁可少提。
- **提醒靠文字匹配。** 提醒没有关联字段，只能看正文里有没有 Task 编号。Router 平时写提醒会带编号，没带的就挡不住。
- **Flag 的检查在长期开着的 Coordinator 里是固定开销。** 每个有过期 Flag 的 Coordinator 一天最多 4 条。Router 的缓存超过 1 小时没用就过期，隔 3 小时叫一次多半要重读全部上下文（12-18 实测一个这样的回合约 1.59 美元，缓存还在时约 0.11 美元）。静音是主要的减少办法。
- **等待检查的缺口已确认存在**（2026-12-22，T250）。等待检查发出后 Worker 不开回合时，会话仍读成 `working`、只剩后台任务，这种情况按规则不算停滞，12 分钟的提醒不会来，之后每 30 分钟只是再问它一次。没有别的时钟会叫 Router，所以验收标准 17 照做。
- **改写一个不挡工作的 Flag，也会让关联的 Task 重新计时。** Flag 不记「什么时候不再挡住」，只有最后更新的时间，分不清是刚解除还是只改了现状。结果是关联的 Task 从那时重新等 20 分钟、次数清零。可以接受：Router 刚看过和它有关的事。有用例定住这个行为，不是 bug。
- **Router 会直接按上限静音。** 走查里用户说「先不派」「过会儿自己看」，Sonnet 的 Router 每次都静音 24 小时，有一次还没等检查来就先静音了。只写「不要直接取最长」没有用。去掉工具说明里的上限数字、改成「通常一两个小时，确实不会更早有变化才更长」以后，两次都静音两小时。上线后回看一周时一起看静音的时长。
- **工作时段跨夏令时、跨午夜的写法**（例如 `"22:00-02:00"`）：支持跨午夜；夏令时切换的那一小时按当地时钟算，不特别处理。
- **推测**：全局静默以后可以并进 Task 的检查（后者覆盖前者的情况，只是晚 12 分钟）。这次不动，先看两者并存的效果。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

（写于实施前。）

- 时钟：`packages/coordinator/src/clocks/`，每 5 秒一轮，一个 Coordinator 一个事务，同一轮共用一次 Worker 读取（`round.ts` 的 `RoundReads`）。顺序在 `index.ts`。
- 空闲：`clocks/idle.ts`，起点的算法和 `clocks/on-hand.ts` 的 `tasksByHolder`（Worker 手上的 Task）可以复用。
- 全局静默：`clocks/quiet.ts`。`ballOf` 是纯函数，`BallFacts` 里有 Question、Flag、提醒的计数；状态存在 `crd_coordinators` 的三列。
- 等待检查：`clocks/wait.ts`，`crd_workers` 的 `wait_checked_at`、`wait_count`。
- Task：`components/tasks.ts`，`crd_tasks` 有 `parent`、`depends_on`、`status_since`；分派记录在 `crd_assignments`。丢弃一个 Task 会连带丢弃它没做完的下级和依赖它的 Task。
- Flag：`components/flags.ts`，`open_flag` 的 `links` 可选；关闭时 `blocking` 归零，`updated_at` 每次更新都变。
- Question：Worker 提的题由 `components/questions.ts` 的 `proposalLinks` 带上 Worker 和条目；Router 用 `ask_user` 自己写的题 `links` 是空的。
- 提醒只有正文（`crd_reminders.text`）。
- 配置：`packages/coordinator/src/preference/`，`schema.ts` 是 zod 定义，`effective.ts` 合成生效值，`runtime.ts` 存取快照。文件是 `.agents/coordinator.yaml`，说明在 `kb/docs/server-api.md`「Agent、Model 与 Effort」。
- 通知：`control/delivery.ts`。Router 的回复只在批次里有用户的话，或回复之后事情都停了且没有未完成的 Task 时才通知，所以检查引起的回合不会通知。
- 默认时间在 `host.ts` 的 `DEFAULTS`，stack 可以用 `--coordinator-limits` 改。时区的取法已有先例（`apps/server/src/domain/work-report/export.ts`）。

### 逻辑变动

- `packages/coordinator`
  - 新文件 `clocks/work-hours.ts`：解析 `"HH:MM-HH:MM"` 的列表；`inWorkHours(at, hours, timeZone)`；`workMsBetween(from, to, hours, timeZone)`。纯函数。时区由 host 给。
  - 新文件 `clocks/task-check.ts`：纯函数 `taskCheckOf(facts, now, limits)` 给出该提的 Task 和每个 Task 的新计数；时钟 `taskCheckClock` 读数、写 `task_check` 记录、更新列。排在全局静默之后。
    - 「相关的 Worker 在工作」：分派到这个 Task 的在用 Worker 里，有状态是 `working`、`waiting_system`、`waiting_user`，或回复还在路上、有输入排队的。Worker 的会话看不见（设备离线、等额度）时也按在工作算，不提。
    - 「挡住」：开着的、挡住工作的 Flag 的 `links` 里有这个 Task；待答 Question 的 `links` 里有这个 Task、持有它的 Worker、这个 Worker 发出的条目或交的 Artifact，或 `for_worker` 是持有它的 Worker；没到点的提醒正文里有这个 Task 的编号（后面不跟数字）。
    - 起点取最晚的：`status_since`、分派时间、持有它的 Worker 变空闲或归档的时间、最后一个依赖或下级完成的时间、关联它而现在不挡工作的 Flag 最后更新的时间、Question 和审阅了结、提醒到点或取消的时间、用户交回的时间、静音到期的时间、Coordinator 重新打开的时间。
    - 计数：起点变了就清零。提一次加一，下次不早于这次之后 `taskCheckMs × 2^count`，上限 `backoffCapMs`。
    - 等待检查的缺口：Worker 只剩后台任务，从第一次没应的等待检查起满 15 分钟还没开回合，就不算在工作，起点是它上一回合结束。
  - 新文件 `clocks/flag-check.ts`：纯函数 `flagCheckOf(flags, tasks, lastAt, now, hours, timeZone)`；时钟写 `flag_check` 记录、更新 `flag_checked_at`。不在工作时段直接返回。
  - `clocks/quiet.ts`：`BallFacts` 加「有静音中的未完成 Task」，算作有人拿着。
  - `tools/`：`mute_check`（Router 的工具表）；`open_flag`、`update_flag` 的新拒绝；`ask_user` 给 Router 自己写的题补 `links`。
  - `components/tasks.ts`、`components/flags.ts`：静音的读写；状态变化、Flag 更新时清掉静音。
  - `preference/schema.ts`、`effective.ts`、`runtime.ts`：`work_hours` 和 `checks`，解析时长和范围（`task_after` 5 分钟到 24 小时，`flag_every` 1 到 24 小时，两个静音上限最长 30 天）；`patchSchema` 去掉这两项，和 `context_limit` 一样。
  - 阈值的取法：时钟和 `mute_check` 用这个 Coordinator 配置快照里的值，快照里没有就用 `host.ts` 的默认。默认值仍可用 `--coordinator-limits` 改，供 stack 和测试用。
  - `schema.ts`、`store.ts`、`types.ts`、`host.ts`：七列、两种记录的类型、`taskCheckMs`（20 分钟）、`flagCheckMs`（3 小时）、`muteTaskMaxMs`（24 小时）、`muteFlagMaxMs`（7 天）、host 的时区。
  - Router 换会话时，简报的历史不带旧的检查记录（清单以当时为准），和 `worker_idle` 一样处理。Task 和 Flag 的读取里带上静音。
- `packages/prompts`：`clocks.ts` 加两种记录的正文；`router.ts` 加规则；工具说明、回执和拒绝的文字；Thread 给 Router 的渲染认识新记录。
- `packages/http`、`packages/connection`：类型和 `API_VERSION`。
- `apps/server`：迁移，`api-contract.ts`，host 的时区，首次设置向导的配置模板。
- `apps/web`：Thread 上两种记录的文字（中英文），Task 和 Flag 详情的静音一行，Storybook 里各补一个例子。
- 文档：`kb/docs/coordinator/foundation/12-sessions-clock-faults.md` 加两种时钟，并把「不用模型轮询来盯」那句的范围写清（由程序算清单，清单非空才叫模型）；`10-components.md` 的 Flag 和工具；`agent-messages.md`、`glossary.md`、`server-api.md`（配置文件的新项、接口）、`verification-steps.md`；`deployment.md`「下一次发布 live 要多做的事」接着写上版本和迁移。

### 第一部分实施时改动的细节

都在实现细节的范围里，和 T247 的 Worker（background-wait-alert-plan）对过前五条。

1. **等待检查没人应的 15 分钟从第一次没应的那次算**，不从最后一次算。等待检查每 30 分钟重发一次，也会改 `wait_checked_at`，按最后一次算，时间会一再往后推。
2. **存「上次提到的时刻」，不存「下次的时刻」**（`check_at` 代替 `check_next_at`）。重新读取配置改了 `task_after`，正在计时的 Task 当场按新值算，不用改库里的数。
3. **多两个起点**：Worker 归档的时间；关联的、现在不挡工作的 Flag 最后更新的时间。
4. **Router 自己提的 Question 还关联题里写了编号的 Task**，不只是这一批里 Worker 的条目。因为 Task 的检查而提问时，那一批里没有 Worker 的条目，光靠条目挡不住。提示词里请 Router 在问题和提醒里写上 Task 的编号。
5. **下级自己依赖上级时提上级**。两个互相等，都不提就永远没人管。
6. **等用户审阅的文件也算挡住**，和 Question 同样处理，交文件的 Worker 归档了也算。
7. **Question 的 `links` 里没有 Artifact**，那一支没有做。
8. **`task_check` 不算「有起色」**：全局静默的加倍不因它清零；Router 被它叫醒后没做什么，也不当作「事情都停了」去通知用户。
9. **回执**：静音被截到上限时写「the longest allowed」。
10. 新规则碰到了旧用例：几个原有测试里挡住工作的 Flag 没写 Task，补上了 T1；空闲和全局静默的测试把 Task 的检查推到很远，免得它先叫醒 Router。断言都没改。

一轮时钟在 live 库的拷贝上从 14.3 毫秒变成 16.5 毫秒（中位，全部 Coordinator 合计），查询数不随 Worker、Task、Flag 和 Question 的数量增加。

### 第二部分实施时改动的细节

前两条和 T247 的 Worker（background-wait-alert-plan）对过，正文和验收标准 11 已经照着改。

1. **`flag_checked_at` 记上一次看的时刻，写没写记录都更新。** 原来写的是「上一条记录的时间」：没看出问题的那次不算，之后每 5 秒一轮都会再看，Flag 一到 3 小时就叫，关联的 Task 一做完也马上叫，而 Router 往往正要自己关掉它。这样才是用户说的「3 小时一次」。没看过的从 Coordinator 建立算起，重新打开的从重新打开算起。
2. **记录第一句两种情况都说到。** 清单里可能只有「刚更新过、但关联的 Task 都结束了」的 Flag，原来那句「3 个工作小时没更新」就不对了。
3. **`mute_check` 的时长分开写**：Task 通常一两个小时，Flag 通常一两天。第一部分只写了「一两个小时」，对等好几天的 Flag 太短。
4. **标题菜单的配置里多两行**「工作时段」和「定期检查」，读取里相应多一个 `meta.checks`，是现在生效的值（文件没写的已经换成默认）。原来只打算在 Thread 上显示记录；这两项只能改文件，用户要有地方看改了有没有生效。
5. **时区由 host 给**（`host.timeZone()`，Server 用这台电脑的时区），每一轮现取。
6. **换夏令时那天照实算**：多出或少掉的一小时按当地时钟计入。
7. **Router 读到的内置配置里 `coordinator` 一段改成一项一行**，加了两项之后写成一行太长。
8. 第一部分的用例只在逐项核对配置快照的地方多写了新字段，断言没有放宽。

一轮时钟在 live 库的拷贝上从 604 次查询变成 643 次（13 个开着的 Coordinator 合计），时间差别小于机器的波动。Flag 再多查询数也不变。

### 实施步骤

分两个 Task 先后做，不并行：两个都要改 `packages/http`、`API_VERSION`、配置的 `checks` 一节和同几份文档。

**一、Task 的检查、静音和 Flag 关联的规则**

- [x] 先验证等待检查的缺口：检查发出后不开回合的会话读成什么状态，决定验收标准 17 做不做。
- [x] 配置的 `checks.task_after`、`checks.mute_task_max`、`checks.mute_flag_max`，时长的解析，`set_preference` 不接受。
- [x] `taskCheckOf` 的测试和实现，时钟、Task 的四列、迁移。
- [x] `mute_check`（Task 和 Flag 都能静音，Flag 的两列在这里加），挡住工作的 Flag 必须关联 Task，`ask_user` 的自动关联，全局静默认识静音。
- [x] 提示词和 `task_check` 记录的正文。
- [x] HTTP 类型、API 版本、Web 上 Task 检查记录和静音一行的显示。
- [x] 文档，对着真实的 claude 走查（X7）。
- 覆盖验收标准 1 到 10、15 到 17，和 14 里属于这三项配置的部分。

**二、工作时段和 Flag 的检查**（依赖一）

- [x] `work-hours.ts` 的测试和实现，配置的 `work_hours`、`checks.flag_every`，首次设置向导的模板。
- [x] `flagCheckOf` 的测试和实现，时钟、`flag_checked_at`、迁移。
- [x] 提示词和 `flag_check` 记录的正文。
- [x] HTTP 类型、API 版本（184）、Web 上 Flag 检查记录的显示。
- [x] 文档，对着真实的 claude 走查（X8）。
- 覆盖验收标准 11 到 13，和 14 里属于这两项配置的部分。

### 测试与验证

- `taskCheckOf` 是「对任意输入都成立」的规则：几个例子加一个固定种子的 property test（任意的 Task、依赖、Worker 状态、Flag、Question、提醒、静音和时间下：被挡住的、有未完成依赖或下级的、静音中的从不出现；同一个 Task 第 k 次不早于上次之后 `taskCheckMs × 2^(k−1)`；起点变了回到第 1 次；一条依赖链上同一时刻最多提最前面没做完的那个）。
- `workMsBetween`：例子加 property test（任意两个时刻和时段下，结果不超过墙上时间；把区间拆成两段，两段之和等于整段；全天时段时等于墙上时间）。跨午夜、空列表各一个例子。
- `flagCheckOf`：例子覆盖验收标准 11 到 13。和时间有关的都用假时钟。
- 用 live 的三个真实片段做用例：文档页那个 Worker 留着 9 小时；回顾报告的 Task 在 `submitted` 停 27 小时；Router 提了题、用户 9 分钟后答完。
- 验收标准各有 Coordinator 包的测试（`packages/coordinator/test/` 新开 `task-check.test.ts`、`flag-check.test.ts`、`work-hours.test.ts`），两种 Router 实现都跑。
- 空闲、全局静默原有的测试不改就通过（全局静默只多一个静音的用例）。
- 提示词：`packages/prompts` 的快照测试；另用文档页那一段 Thread 配新的系统提示词，人工看一次 Router 收到检查后做了什么、会不会用静音。
- 对着真实的 claude（`pnpm stack`，Sonnet，`--coordinator-limits` 把 `taskCheckMs` 调到 1 分钟、`flagCheckMs` 调到 2 分钟，配置里把工作时段设成全天）：建两个有依赖的 Task 和一个独立的 Task，独立的那个派给 Worker 做完后留着不认可；核对记录只列该列的、Router 的处理、静音后不再提、没有通知；开一个 Flag 不更新，核对 Flag 检查记录。按 `kb/docs/verification-steps.md`「Coordinator 的时钟（10b）」的写法补「X7 Task 的检查」「X8 Flag 的检查」。
- 迁移在 live 库的拷贝上演练（`pnpm migration:drill`）。
- 收尾：`pnpm test:remote unit --changed`、`pnpm typecheck`、`pnpm test:remote stories`；按 `kb/docs/reliability-checklist.md` 对一遍。
- 上线要重启 live 的 Server，按 `kb/docs/deployment.md` 走，先问用户。
