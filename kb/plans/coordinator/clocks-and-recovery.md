---
created: 2026-11-30
tags:
  - coordinator
  - reliability
---

# 时钟、换 session、故障

[第 9 期](first-ui.md)先交付人工重试、结束、重开与桌面读接口。原 10a 和 10b 保留恢复和时钟的完整规则，交付批次见[总计划](index.md)。恢复与时钟接入时，再补重开的时钟记账和 Question 通知。机制的出处是 `kb/docs/coordinator/foundation/12-sessions-clock-faults.md` 和 `07-coordinator-worker.md`「状态」。

第五轮 review（2026-12-01）之后重写过，结论在 `kb/docs/coordinator/tech-design-1.md` 第 11 节。改动最大的几处：拿掉了 Claude 暂停之后的「继续」和它背后的「要人批准」，暂停和设备不在线一样只是「设备够不着」（D233）；换会话的条件看会话是不是死的，阈值按 token 数；三种时钟的记账重写；通知改成在事务里记下意图；分两步合入，10a 是换 session、简报、故障、额度，10b 是五种时钟和提醒。

**2026-12-11 修订（只改 10a）**。写这份 spec 时会话包还在 Server 里、第 9 期的直通和打断还排在 10a 前面。之后运行时分层做完了（`kb/plans/2026-12-07-runtime-layering/index.md`：会话跑在设备上，Server 里是它的代理；输入用字符串的输入 ID 引用），第 9 期只做了 Question、end 和 reopen、改名、附件，直通、交回、打断、Router 的模式都还没做。10a 的部分照今天的代码重对了一遍：

- **规则没有变的**：换 session 的条件和做法、三种简报、Worker 连着失败（D281）、Router 自动重试两次、回合超时、额度到点、通知的意图。
- **变了的**：
  - 这一批和 Router 的模式（[coordinator-interactions.md](coordinator-interactions.md) 第 7 条）、界面的最小一套（[web.md](web.md)「10a 这一批的界面」）一起交付，实施步骤合成下面的一张表。
  - 直通还没有，所以「用户直通的输入也触发换会话」「用户在 Worker 的会话里说话把连着失败的次数清零」这几句挪到直通那一批，原文留着、标了出处。
  - 读旧输入的原文要会话包加一个读取（`inputText`）；回合超时和 10b 的停滞要的「旧事件补完了」，代理今天给不出，一起补。
  - 验收标准 10 的「会话的记录没了」改成移走 stack 自己的设备库，不动 `~/.claude`。
- 「现状」整节重写。「方案」里凡是提到的接口、表、函数，今天有的写了在哪个文件，没有的写了由哪一步新增（S1 到 S10，见「实施步骤」）。
- 2026-12-11 审阅（`tmp/2026-12-11-coordinator/summaries/crd-10a-spec-rev.md`）之后又改了一轮：迁移和表结构同一个提交；内置工具调用的内容形状提前到 S2 定；程序用完两次时当场标放弃，不等 `tick`；回合超时的原因叫 `turn_timeout`；连着失败的记账补了一个记号防漏记；S8 拆成 S8a、S8b。
- 10b 那一次没有改，同一天 10a 做完之后单独修订，见下一段。

**2026-12-11 修订（10b 的时钟部分）**。10a 做完、走查通过之后，照那时的代码把 10b 重对了一遍。标着「10b」的各节都改过，10a 的不动。

- **这一批做什么**：五种时钟（提醒、停滞、空闲、Question 的再通知、全局静默），通知只往 `crd_notices` 记一行；连同看得到它们的最小一套界面（Worker 的「停滞」、没到点的提醒的信息条、四种新的系统记录的文字）。
- **这一批不做**：把通知发出去、已读和落点、手机布局（[http-and-push.md](http-and-push.md) 的 11b、[web.md](web.md)，要等用户的手机实测结论）；打断、直接谈和交回（后面的批次）。
- **规则没有变的**：提醒的两个工具和到点合成一条；停滞的两道线、加倍、够不着时跳过；空闲每段只提醒一次；全局静默的加倍和「有起色」；停了很久之后不成串地补。
- **变了的**：
  - Question 的时钟按组算（D305，写这份 spec 之后定的）。记账不加列，从 `crd_notices` 已有的行推出。
  - 时钟读的 Worker 状态是设备的副本，副本比事件先到。每种时钟读副本的什么、拿什么下结论，列成了一张表（「时钟」开头）；空闲和全局静默多一条「它结束的回合 Thread 上都有了没有」。
  - 直接谈还没有：全局静默里「用户在和 Worker 直接谈」、空闲里「用户在和它直接谈的不提醒」这一批没有数据，写法上不用为它留分支（见各自那一节）。打断还没有：停滞的提示词不提打断。
  - 停滞的起点和记号（`stall_key`）改简单了；全局静默的记账少一列；10b 的五种不是每次 `tick` 都跑。
  - 实施步骤重切成 B1 到 B9，每步标了类别和依赖。实机走查要把阈值调短，Server 加一个只给走查和调阈值用的环境变量（「选项」）。
- 原来的「10b 开工前要重对的」那张清单已经逐条改进正文，删掉了。
- 2026-12-11 审阅（`tmp/2026-12-11-coordinator/summaries/crd-10b-spec-rev.md`）之后又改了一轮：
  - 时钟要的会话事实都经 `readWorkers` 和工作层的函数拿，那几个函数和 `readWorkers` 的参数提前到 B1（审阅 B1：`src/clocks/` 不能碰会话包，B3、B4 并行时也不该共改 `workers/sessions.ts`）。
  - 全局静默第一次记下一次时间时，同时把 Thread 那一刻的最大 `seq` 记进 `quiet_entry`（审阅 B2：原来第一段安静里两轮时钟之间走完的一个回合看不出来，会误叫）。
  - 七条建议都采纳了，写进了各自的步骤。
  - 用户定了两件事（brief 决定 10、11）：发到 live 时已经放着的 Coordinator 被叫醒不影响，不加列、不做发布前处理；默认阈值不放宽。「风险与待定」里那两条改成了结论。

## PRD

### 背景

桌面路径先由用户消息和 Worker 回合结束推动。实际工作还会遇到 Worker 卡住没有输出、Router 忘了开下一个 Task、会话的 context 满了或进程丢失。本 spec 约定程序怎样处理这些情况。

### 目标

`prd.md` 5.3 的第 12、13 条成立：session 可以换、身份不变；球掉了系统叫醒 Router。

### 功能与交互

先做的一步（10a）：

1. **换 session**：
   - Router：context 占用过阈值时，下一个 batch 送进一条新会话；用户可以手动要求换，同样是下一个 batch 生效，那时按 Coordinator 现在的模式开。Router 停下了的时候手动要求换：当场换，没处理完的那个 batch 在新会话里接着走。
   - `advisor` 的用量超过派活阈值时，Router 发来的话和 `@名字` 进新会话。用户在会话内直接谈时只提示用量，可手动换。缓存过期且用量超过低阈值时，无论输入来自哪里都换。
   - 上面这几种都等它手上没有活的时候才换：会话正在工作（在回合里、收下了话还没开始、后台任务还在跑、正排着队回来）时，这条输入照常送进现在这条，要求留着，下一次再看。
   - 任何 role 的 Worker，会话死了（没启动起来，或者要回来而回不来）时换：再给它发话不再被拒绝，话进一条新会话。只是 Agent 进程出错退出或者被杀的不算死，再发话它在原来那条会话里回来（D229）。
   - 新会话的第一条输入是简报加这一次要送的东西，简报的内容按 `foundation/12` 的表。
   - 换了之后 Thread 上记一条。Worker 还是同一个，名字不变。
2. **Worker 的故障**，前两种第 4、6 期已经做了记录和 state，这一期加第三种：
   - Dispatcher 崩了或者重启、额度用完、被 Claude 的暂停停掉：会话包自己让它回来。
   - 只是一个 Worker 的 Agent 进程出错退出或者被杀：会话包不自动恢复（它可能是真坏了）。Thread 上有一条要 Router 处理的记录；Router 再给它发话，它就回来。
   - 一条会话要回来而回不来（设备上的会话记录没了）：程序自己给它换一条新的，把没送到的话接着送进去，每句只送一次，记一条参考用的。
   - **连着失败到线就要人来管**（D281）：一个 Worker 连着几次没启动起来、进程出错退出或者回不来，中间没有一个正常结束的回合，到了线（默认三次）之后 Router 再给它发话被拒绝，返回写明要让用户知道、不要另开一个 Worker 做同一件事。用户在它的会话里说话照常让它回来，次数从头算（直通那一批才有这个入口。这一批里到线的 Worker 一直停在出错、标着要人来管；用户要它的事接着做，告诉 Router 另开一个 Worker 接手）。
3. **Router 的故障**：一个 batch 没处理完、Router 停下了，程序自己重试，规则和第 5 期手动的重试一样。
   - 2026-12-08 已先做了一小块（runtime-layering 决定 9，`私有归档·2026-12-08-rl-router-retry.md`）：原因是会话丢了（`session_lost`）的，`pump` 自动重试一次，再丢就停；用户手动重试后重新有一次。是不是自动的那次按这个 batch 的尝试推出（`delivery.ts` 的 `retriesByItself`），没有存标记。做 10a 时把它并进这里的两次，次数和「程序已经放弃」的标记按这里的写法存下来，替掉那个推断。
   - 第一次：按那一刻的事实，在同一条会话里再送，或者换一条会话。
   - 再不行：换一条会话重来。
   - 还不行：停下，Coordinator 上标明 Router 停了、原因是什么、程序已经试过了，并记下要给用户发一次通知。用户手动重试或者手动换一条会话后接着走，程序重新有两次自动的机会。
   - 不确定送到没有的：先等一小会儿（它的回复可能就在路上），没等到再按上面的来。
   - Router 的一个回合太久没有结束（时限很宽）也按没处理完算：别的时钟都把「Router 在处理」当成球在某处，不会发现它卡住了。时限从这条输入交出去算起；超时的那条会话当场停掉，它之后再来的调用和回复都不算数。
4. **Router 在等，不算故障**：
   - 等额度：到点之后程序把那个 batch 接着送，不算一次重试。用户不想等可以随时手动重试，没到点也行（升级了套餐、额度提前恢复时不该被卡住）。
   - 等额度而要人来管的，程序不自己送，等用户重试：重置时间读不出来、超过 24 小时、连着撞到第四次。界面上写明是哪一种，知道重置时间的照样写着；和 Router 停下了一样记下要给用户发一次通知。
   - 设备够不着（不在线，或者 Claude 被暂停了）：原来那条输入留着，够得着之后它自己发出去。程序不为够不着写特例：这时停下了要重试的照样试，新的那次尝试的输入同样留着；只是看不到输出的时候不算回合超时。暂停解除之后一切照常接着走，没有「继续」这一步（D233）。
5. **提示词**：三种简报的文字。

和 10a 一起交付的另外两样（2026-12-11）：Router 的模式（新建时选 `in-project`、之后可以换，规则在 [coordinator-interactions.md](coordinator-interactions.md) 第 7 条），和界面上看得到的最小一套（新建时的高级选项、手动换 session 的入口、这一批加的状态怎么显示，在 [web.md](web.md)）。

后做的一步（10b；2026-12-11 照 10a 之后的代码重对过）：

6. **提醒**：Router 用 `set_reminder`（D295，2026-12-03，原名 `remind_me`）写明多久之后叫它、带一句话；能列出还没到点的，能取消。到点记一条要它处理的 entry。重启和 reopen 都不丢。
7. **停滞**：一个 `working` 的 Worker 太久没有输出，或这个 turn 的总时长过线，标成 `stalled`，记一条要 Router 处理的 entry，带上是哪道线、从什么时候算起、最近一次有输出是什么时候、正在做哪一步、用掉的 token、手上的 Task、是不是回合已经结束只剩后台任务。还停着就再提醒，间隔加倍。它又有输出了、或者不在工作了，就不再算停滞，下一次重新从头算；总时长过线的那种不因为有输出重新算。它所在的设备够不着、设备刚连上还没对完账时不标：那时看不到它的输出，不说明它卡住了。
8. **空闲的提醒**：一个 Worker 停在 `idle` 超过阈值，提醒 Router 一次；这一段空闲里不再提醒。替它问的 Question 答完了、Coordinator reopen 了，算新的一段。它最后一个回合的回复还没进 Thread 时先不提醒（Router 还没看到它交了什么）。
9. **Question 的时钟**，按组算（D305）：一组 Question（Router 一次 `ask_user` 提的那几题）里还有 `open` 的，从提出起超过时限，程序记下要再给用户发一次通知，写明等了多久；还没答完，间隔加倍再记。组里都不再 `open`（答了、跳过、取消）就停。不叫醒 Router，Thread 上也不记。这一批只记，不发。
10. **全局静默**：还有没做完的 Task，而没有 Worker 在工作或在等系统、没有 Worker 的回复还在路上、没有 `open` 的 Question、Router 没有没到点的提醒、Router 没在处理也没有能叫醒它的还没送的 entry（只攒着参考用的不算），持续超过阈值，记一条要 Router 处理的 entry，带上没做完的 Task 和各个 Worker 的 state。Router 看了却没让球落到哪里，再叫，间隔加倍；中间有了别的动静（用户说了话、Worker 交了回复）就从头算。
11. **停了很久之后不成串地补**：Server 停机、Coordinator end 了几天再 reopen，回来之后每种时钟对每个对象最多响一次，下一次从这时算起。只有提醒是欠着的：期间到点的提醒在 reopen 之后合成一条一起处理。`ended` 的 Coordinator 不走任何时钟。
12. **提示词跟着功能加**：Router 被提醒停滞、空闲、没人在工作时各怎么做（`prd.md` 5.9 的那三条；停滞时这一批能做的是接着等、给它发话、问用户、归档，打断做出来时再加一句）；`set_reminder` 什么时候用：要等外面的事（CI、部署、某个时间点）就留一个、写明等什么，要等用户就提 Question，不只在回复里说「等」（D295）；两个新工具的说明，`set_reminder` 的说明里写「到点叫醒你」。
13. **界面上看得到的最小一套**：Workers 栏和 Worker 的会话里标出「停滞」；中间栏头部下面没到点的提醒的信息条（D296）；提醒到点、停滞、空闲、没人在工作这四种系统记录在 Thread 上各写成一句人话。只做桌面。

各个阈值是 Coordinator 包的选项，有默认值，默认值按 `foundation/12` 写的范围取，第 13 期按实测调。Server 有一个只给走查和调阈值用的环境变量可以改它们（「选项」）。

### 不做的事

- Claude 暂停解除之后要用户批准才继续（D233）。暂停期间命令留着，解除之后照常；这个功能以后可能拆掉，不让它伸进这一期的规则里。
- Autopilot 打开时 Question 的那一支（叫醒 Router 代答）。
- 检测 harness 自己报出来的连续失败（在 `kb/docs/coordinator/alternatives.md`）。
- 对 Router 打开「缓存过期就换会话」：等简报的质量实测过。
- 把通知真的发到手机上：这一期只在数据里记下要发什么，第 11 期接到 Web Push。
- 第二台设备上的验证（D234）。
- 10b 另外不做的（2026-12-11）：
  - 通知的投递、已读和「上次看到哪」、通知点开的落点、手机布局：[http-and-push.md](http-and-push.md) 的 11b 和 [web.md](web.md)，要等用户的手机实测结论。
  - `reply`、`flag` 两种通知的记账，和「回复之后事情都停下来了」（D245）的判断：归 11b。这一批只把它要用的 `ballSomewhere` 做出来。
  - 打断一个 Worker、在 Worker 的会话里直接谈和交回：后面的批次。依赖它们的条件这一批怎么办，写在「时钟」各节。
  - 让用户在界面上取消提醒、改阈值：提醒只能看（D296），要取消对 Router 说。

### 验收标准

时间有关的用假时间的测试验，其余用试验台。括号里是 `prd.md` 第 10 节的编号。

**10a**

标着「直通那一批」的几句要有用户直通才验得了，这一批不验，原文留着，直通做出来时连同它的验收一起验。Router 的模式自己的验收在 [coordinator-interactions.md](coordinator-interactions.md) 验收标准 6，界面的在 [web.md](web.md)，都在这一批的 S10 走。

1. 换 `advisor` 的会话（17）：
   - 手动要求换，再给它一条输入：component 不变，新会话的第一条输入是简报加这条输入，Thread 上多一条只给用户看的记录。
   - 缓存过期而且用掉的 token 超过低阈值后再给它一条输入：进了一条新会话；没到低阈值不换；读不出用了多少 token、读不出缓存什么时候过期的不换。用量超过派活阈值且缓存仍有效时，Router 发话或 `@名字` 才换。
   - 它正在工作时来的输入（在回合里；收下了话、第一条消息还没出来；回合结束了后台任务还在跑；正排着队回来）：送进了现在这条，要求还留着；它空下来之后的下一条输入才换。
   - 会话内直聊和交回总结即使超过派活阈值也不因用量换。带附件和排队的输入逐条按来源判断。
2. 换 Router 的会话（18；28 的后一半）：
   - context 占用过阈值：下一个 batch 进了一条新会话，Thread 连着，只多一条记录；新会话的模式和原来那条一样。
   - `isolated` 和 `in-project` 之间换模式，再手动要求换：下一个 batch 的新会话按新的模式启动。
   - Router 停下了（包括程序已经放弃的）时手动要求换：点一次，那个 batch 就在新会话里接着走，里面有简报、batch 的原文和之前已经做了的调用。Router 在等额度时要求换：之后到点或者手动重试，送进的是新会话。
3. Worker 的进程没了（19）：
   - 只杀掉一个正在工作的 Worker 的 Agent 进程：它没有自己回来，Thread 上有一条要 Router 处理的记录；Router 给它发话之后它回来了，还是同一条会话。
   - Dispatcher 崩掉再起来：正在工作的 Worker 自己回来接着做，Thread 上有记录。
   - 正常重启 Dispatcher：它退出时没有任何启动命令发出；它再连上来之后，正在工作的 Worker 自己回来。
   - 连着失败（D281）：同一个 Worker 连着三次失败（没启动起来、进程出错退出、回不来各造一次，混着算），中间没有正常结束的回合：第三次的那条要 Router 处理的记录写明已经到线；之后 Router 给它发话被拒绝，没有拉它回来、没有换会话，返回的文字写明下一步；全貌里这个 Worker 标着到线。用户在它的会话里说一句：它回来了，次数从头算（直通那一批）。中间有过一次正常结束的回合（包括它在回复里说做不下去）、或者其中一次是 Dispatcher 崩了、额度、设备够不着、被打断、被停掉：不算连着，没有到线。
4. 会话死了换一条：
   - 一个 Worker 的会话回不来了（两种各造一次：harness 说这条会话恢复不了；设备上没有这条会话的记录，代理替设备报的）：它换了一条新会话。没送到的两句话（一句带着 Task，一句话里有附件的路径）在新会话的第一条输入里各出现一次，文字和当初交出去的一样（Task 的内容在，路径原样），前面是简报，简报里没有重复这两句；会话包自己写的那句「接着做」不在里面。这个回合的回复指回这两句各自的 entry。两句里有一句还只是 Server 上一条没发出去的命令（设备从来没收到）：照样带上，文字一样。
   - 上面那个「回不来」的事件还没交到、Router 又给它发了一句：新会话里先是没送到的那两句、再是这一句，一句没丢；迟到的事件没有再换一次，也没有多记。（原文是「用户又直通了一句」，那一种在直通那一批验。）
   - 新会话也启动失败：没有再换，Thread 上是一条要 Router 处理的记录。Router 再给它发话：又换了一条。
   - 一个没启动起来的 Worker（任何 role）：再给它发话，话进了一条新会话，它不再是 `error`。
   - 换的途中 Server 重启（提交之前、提交之后启动命令发出之前）：最后恰好有一条新会话，那几句话恰好送了一次。
5. Router 的自动重试（20）：让 Router 的会话连续失败，重送、换会话、停下三步依次发生；停下时旧会话被停掉了，数据里记了一条要发的通知，只有一条。之后手动重试或者手动换一条：接着走，「程序已经放弃」的标记没有了，再失败时程序又自动试了两次。不确定送到没有的：宽限之内它的回复到了，没有重试；没到，换了一条会话。
6. Router 的一个回合超过时限没有结束（从输入交出去算）：按没处理完处理，换了一条会话；旧会话之后再来的工具调用被拒绝、没有记进 Thread。下面几种都不算超时：输入还留着没交出去；设备够不着；旧事件还在补发；Server 刚重启、从停机前算已经过了时限；处理这条输入的回合其实已经结束、事件还在交付的路上。
7. Router 撞了额度：
   - 回合结束的那一个事件处理完，Coordinator 上就有它在等额度和到几点，没有重送、没有换会话。
   - 到点后那个 batch 接着处理，送进的还是原来那条会话，没有算成一次重试。
   - 到点的那一刻用户也点了重试：batch 只送了一次。没到点时用户点重试：送出去了，会话包那边算了一次继续。
   - 要人来管的（不知道到几点、超过 24 小时、连着撞到第四次）：到任何时候都没有自己接着送；全貌里读得出是哪一种，数据里记了一条要发的通知。连着撞的第一到三次都是自动的，没有记通知。
   - 等额度时 end 再 reopen：没有立刻再送；到了点的第一次 `tick` 接着送。
8. 设备够不着的时候（离线、Claude 被暂停各一遍）：Router 的回合进行到一半被停掉的，自动重试照做了一次，新的那次尝试的输入留着没发，过了宽限 Router 是在等设备；额度到点的，那句话留着没发；换会话的，新会话的启动命令留着。够得着之后各自发出去、接着走，没有再多出一次尝试。同一台设备上 Codex 的 Worker 在 Claude 被暂停时照常。
9. 简报：三种各用固定的数据逐字对；预算不够时按写明的先后压，Status、开 Worker 时的那段话和这一次要送的东西一个字不少；用户的话原样。
10. 设备上的会话记录没了（23）：end 这个 Coordinator，停掉 stack 的 Dispatcher，把 stack 自己的设备库（连同 `-wal`、`-shm`）改名留存，再启动 Dispatcher，reopen，然后对 Router 说一句、让它给一个留着的 Worker 发一句：两条会话各换了新的，带着简报接着走，Thread 连着。（2026-12-11 改：原来是把 `~/.claude` 里那几条会话的原生记录移走。stack 的 claude 用的是用户真实的 `~/.claude`，这一批不去动它；「harness 说恢复不了」那一种只在包的测试里造。「把库导出再导入」第 9 期已经验过，这里不重复。）
11. 对着真实的 claude（Sonnet，经代理）：
    - 手动换一条 Router 的会话之后接着说话：新的 Router 接得上之前的事，没有重新问已经定过的，没有重开已经开过的 Worker。记录下来，改文字最多三轮。
    - 用试验台和 `pnpm stack` 走验收标准 3 的前三种（只杀一个 Worker 的 Agent 进程、Dispatcher 崩掉再起来、正常重启 Dispatcher）。连着失败到线只靠包的测试。
    - 让 Router 的会话丢一次（它在写回复时重启 Dispatcher）：Thread 上是「停下」之后直接接着新会话的回复，这个 batch 有两次尝试；新会话的第一条输入里是简报，不是只有一份 Status。
    - 在 stack 里暂停 Claude 再解除：暂停时 Router 和 Claude 的 Worker 都停着，全貌里写着在等什么；解除之后没有人点任何东西，它们接着走。
    - 界面：[web.md](web.md)「10a 这一批的界面」列的每一处，在 stack 的页面上各看到一次，截图留证据。

**10b**（2026-12-11 照现状改过）

要有直接谈才验得了的几句标着「直通那一批」，这一批不验。界面的几处在 B8 的测试和 B9 的走查里验。

12. 停滞：
    - 一个 Worker 工作中超过阈值没有输出：全貌里它是 `stalled`，Router 被提醒。一直有输出、这个 turn 的总时长也没过线的不标。
    - 过了总时长那道线的标，提醒一次；之后它每几秒有一次输出，到下一次加倍的时间之前没有再提醒。
    - 回合结束了只剩后台任务的 Worker，两道线从回合结束时算起。
    - 空闲了半小时的 Worker 刚被发话、空闲释放之后正在回来的 Worker：不标。收下了话、迟迟没有第一条消息的：从收下算起过了「没有输出」那道线才标。
    - Worker 所在的设备够不着（离线、Claude 被暂停各一遍），或者设备刚连上、这次连接还没对完账（`replaying`）时过了线：不标，记账不动；设备一直在跑、回来之后还停着的才标，间隔接着原来的。
    - 提醒之后它有了输出：`stalled` 没有了；之后又停住：从头算，不沿用加倍过的间隔。
    - 读全貌和 `tick` 是同一个判断：`tick` 记下提醒的那一刻读全貌，这个 Worker 是 `stalled`，哪道线、从什么时候起和那条 entry 上的一样。
13. 空闲超过阈值：提醒一次，Router 留着它之后不再提醒，`advisor` 也一样。替它问的 Question 答完之后又空闲过了阈值：再提醒一次。副本上它已经空下来、最后一个回合结束的事件还扣着没交到：过了阈值也不提醒，也不算提醒过；事件交到之后还空闲着、过了阈值才提醒。
14. Question，按组（D305）：
    - 一组两题都 `open`，超过时限：`crd_notices` 多了一行（`event` 是 `question`，`ref` 是组里第一题的短 ID，`occurrence` 是 2），内容里有等了多久、还有几题没答；Router 没有被叫醒，Thread 上没有多出东西。还没答完：下一行在两倍的间隔之后，再下一行四倍。
    - 组里答了一题、另一题还 `open`：照样记，内容里的问题是还开着的那一题。都答了、跳过、取消之后不再记。两组各算各的。
    - 这一步合入之前提的、已经等了很久的一组：第一次 `tick` 记一行，之后照加倍来，没有成串的。
15. 全局静默（14）：
    - Router 归档了最后一个 Worker、还有没做完的 Task：过了阈值 Router 被叫醒。
    - 「球在某处」的每一条各造一次「只有它成立」：都不叫。Router 是 `stopped` 或者在等的时候：不叫。没有 Task 的 Coordinator：不叫。（用户在和 Worker 直接谈的那一种，直通那一批。）
    - Router 被叫醒、回了一句、什么都没派：下一次在两倍的间隔之后，再下一次四倍。中间用户说了一句话：之后从一倍算起。
    - 第一段安静里、到点前几秒用户说了一句，Router 几秒答完又空下来（两轮时钟之间走完的一个回合）：原来到点的那一刻不叫，Router 答完之后重新等满一倍。
    - 一条因为附件送不过去而作废的话：不挡着它叫。一条还在等附件传完的话：挡着。
    - 一个 Worker 的回合在副本上已经结束、结束的事件还扣着没交到：不叫；事件交到、Router 处理完之后还是安静的，从一倍算起。这个 Worker 的会话是死的：这一条不挡着它叫。
    - 把 `tick` 的间隔换成几种不同的值重放同一段经过：叫的次数一样。
16. 一个 Worker 撞了额度：state 是 `waiting_system` 带原因，不标 `stalled`，没有停滞的提醒；到点后接着做（15）。
17. 提醒：Router 留一个两分钟的提醒，中间重启 Server：到点照样被叫醒。取消掉的提醒到点没有动静；到点的那一刻取消：两样只成一样。end 期间到点的两个提醒：reopen 之后是同一条 entry，在同一个 batch 里。Router 的回合出错重试时，附的「已经做了的调用」里有它留的提醒。换了一条 Router 的会话之后，简报的 Status 里有还没到点的提醒。全貌的 `reminders` 里只有还没到点、没取消的。
18. 停了很久之后：Server 停了三小时再起来、Coordinator end 了两天再 reopen，各看第一次 `tick` 和之后的十次：每一组 Question、每个 Worker、全局静默各最多记了一次，没有成串的；reopen 之后空闲和静默都从 reopen 的时间算，还开着的一组 Question 的下一次通知不早于 reopen 之后一个时限。
19. 对着真实的 claude（Sonnet，经代理；阈值用「选项」里的环境变量调短），记录下来，改文字最多三轮：
    - 一个 Worker 停滞的提醒到了：Router 先看它多久没有输出、在做哪一步，再定接着等、给它发话、问用户还是归档；没有只凭一次提醒就归档一个还在跑一条长命令的 Worker。
    - 归档了最后一个 Worker、还有没做完的 Task，全局静默的提醒到了：Router 让球落到了某处（开了该开的 Worker，或者提了 Question）。
    - 让 Router 等一件外面的事：它留了提醒、写明等什么，没有只在回复里说「等」；这期间全局静默没有叫醒它；到点它被叫醒、接着办（`prd.md` 第 10 节第 41 条）。
    - 一个 Worker 做完之后让 Router 留着它：空闲的提醒到了一次，之后没有第二次。
    - 界面：「时钟」里「界面」那一节列的每一处，在 stack 的页面上各看到一次，截图留证据。
    - 「它在 `waiting_system` 时 Router 没有去换掉它」真机上造不出来（要撞额度）：只靠包的测试证明等额度的 Worker 没有停滞的提醒，提示词里有那一句。

## Tech Design

### 现状

2026-12-11 对着代码写的。没写包名的文件都在 `packages/coordinator/src/` 下。

**Coordinator 包里已经有的**

- 主循环（第 5 期，`control/`）：
  - `pump`（`delivery.ts`）建 batch、开尝试，按 `ctx.router.usable` 决定 `deliver` 还是 `replace`。
  - 手动的 `retryRouter` 和它的三行表（`delivery.ts` 的 `retry()`）：三行都不看设备此刻够不够得着、额度到没到点。
  - 一次尝试的全文是 `composer/attempt.ts` 的 `attemptText`：`replace` 时前面放一份 Status（`board.ts` 的 `boardStatus`，截面是这个 batch 的第一条之前），后面附已经做了的调用。
  - Router 每次进 `stopped`、`waiting` 记一条只给用户看的系统记录（`delivery.ts` 的 `enter()`），原因里的 `entry` 指着它。
  - Router 撞额度：处理那个事件的事务里把整份计划写进 `router_reason`（`until`、`resetsAt`、`manual`、`manualReason`、`rearms`），Router 进 `waiting`（`createReports().failed`）。到点之后没有人接着送。
  - 会话丢了自动重试一次：`delivery.ts` 的 `retriesByItself`，`pump` 和 `tick` 都调，按这个 batch 的尝试推断，没有存次数。
- Router 的运行接口（K18，`control/router.ts` 的 `RouterRun`）：`inputDelivered`、`deliver`、`replace`、`stop`、`usable`、`isCurrent`、`describe`、`currentTurn`。
  - `describe()` 给第几条、会话 ID、模式、`contextUsage`（`usedTokens`、`windowTokens`、`percent`）。读不出是不是估的，也读不出会话空不空着。
  - `usable` 是：会话不是死的，而且没结束，或者结束的原因是 `stopped`、`released`、`lost`、`halted`。
  - 没有 `retire`、`overdue`。
  - 两个实现：`control/router-harness.ts`（用会话包）和 `test/support/scripted-router.ts`（按脚本回答）。
- `tick`（`control/kick.ts`）：重试还留着的附件（`deliverHeld`）、查回复里提到的文件（`checkReplyFiles`）、给空闲而有话该送的 Coordinator 补一次「看一眼」、给会话丢了该自动重试的补一次。`Coordinators.tick(now?)` 的参数没有用到，时间取 `ctx.now()`。Server 的定时器（`apps/server/src/runtime.ts`，间隔是 `agentSessions.tickMs`，默认 1 秒）先调会话包的 `tick`，再调它。
- 该送给 Router 的话由 `control/thread.ts` 的 `pendingForRouter(ctx, tx, coordinatorId)` 一处算，返回 `entries`、`wakes`、`blockedBy`。
- Worker（第 6 期，`workers/`）：
  - 送输入只有一个入口，`sessions.ts` 的 `sendToWorker`。调它的只有 `message_worker`（`registry.ts` 的 `messageWorker`，`origin` 是 `coordinator_router`，文字是 Router 的话加 Task 的那一块）。会话是死的就拒绝（`dead_session`）。
  - 开 Worker 是 `registry.ts` 的 `openWorker`，第一条输入的 `origin` 是 `coordinator_first_input`；启动参数和这条输入的文字由 `composer/first-input.ts` 的 `workerComposer` 给。
  - 会话事件记成 entry（`events.ts` 的 `workerEventEntry`）：`start_failed` 是要 Router 处理的，带 `sessionUnusable`；`ended`（`failed`、`lost`、`halted`，而且不是使用者要它停的）；`recovered` 是参考用的；`recovery_failed` 是要 Router 处理的，带 `retryable` 和 `returnsOnMessage`。
  - 一条 entry 引起的输入记在 `crd_entries.input_session`、`input_id` 上（会话 ID 和输入 ID，都是字符串；`store.ts` 的 `recordWorkerInput`）。回合结束按事件上列的输入 ID 指回 entry。
  - state 现算（`state.ts`）：`error`（`start_failed`、`recovery_failed`、`process_failed`，带 `returnsOnMessage`）、`waiting_system`、`waiting_user`（替它问着 Question）、`working`、`idle`。
- 第 9 期做了的：Question（一组一组地问和答）、end 和 reopen、改名、带附件的话（`held`）、Artifact。`crd_notices` 只有提 Question 时写的一行（`store.ts` 的 `recordQuestionNotice`），`event` 的类型只有 `question`。
- 表（`schema.ts`）：`crd_router_sessions` 有 `mode`；`crd_coordinators` 有 `router_mode`、`features`、`defaults`。这一期要的列（见「数据变动」）都还没有。

**还没有的**（这份 spec 原来当成已有的）

- 用户直通、在会话里直接谈和交回、打断、重新启用归档的 Worker：`say` 只给 Router，没有 `flushDirect`。
- Router 的模式：`commands.ts` 的 `create` 对 `in-project` 抛 `not_supported`，Server 建的时候写死 `isolated`，没有 `setRouterMode`、`syncRouterItems`。这一批做（S7）。
- `features` 没有哪个功能读它；没有 `notify_router`、`set_defaults` 这两个工具。
- `src/notices.ts`、`src/clocks/`、`src/composer/brief.ts`、`src/workers/switch.ts`、`src/attention.ts` 都不存在。

**会话包给的**（`packages/sessions`）。会话跑在设备上；Server 里用的是同一个接口 `SessionsApi`（`src/sessions.ts`）的代理（`src/remote/proxy.ts`），读的是副本表和还没到设备的命令。

- `get(sessionId)`：`status`（`starting`、`running`、`ended`）、`endReason`、`dead`、`working`、`busySince`、`quietSince`、`inTurn`、`turnStartedAt`、`turnEndedAt`、`lastOutputAt`、`backgroundTasks`、`contextUsage`（`usedTokens`、`windowTokens`、`estimated`、`cacheTtlMinutes`、`at`，另有算出来的 `percent` 和 `promptCacheExpiresAt`）、`recovering`、`recoveryFailed`（`reason`、`retryable`、`error`、`inputs`：没送出去的输入的 ID）、`wait`、`stopRequested`、`replaying`。
  - 还没到设备的命令也算进去：有没发出去的输入时 `working` 是真，会话已经结束的是 `recovering`。
  - `replaying` 在代理里现在恒为假。S1 补。
  - 10b 的停滞要用的两样，这次没有重新核对，照原文留着：`lastOutputAt` 只有产生了 item 的消息才更新，每次启动成功时清掉；正在做的那一步。`wait` 是从分开存的两样算出来的：额度的计划（`usage_limit`），和报告过的设备够不着（`device_offline`、`claude_halted`）。
- `blocked(sessionId)`：`device_offline`、`claude_halted` 或空，说的是此刻。设备连上了、这次连接还没对完账（它还没说 `sessions.synced`）的那一小段，`blocked` 是空，副本却可能还是断线前的。
- `input(sessionId, inputId)`：送达状态（`delivery`）、交给 Agent 的时间（`sentAt`）、归到了第几个回合（`turn`）、`origin`。输入还只是 Server 上一条没发出去的命令时，`item` 和 `sentAt` 是空。
- `item(sessionId, itemId)` 按 item 的编号读。**按输入 ID 读原文的函数没有**：没变成 item 的输入（命令没到设备）原文只在代理的命令行里。S1 补。
- `items(sessionId, { after, upToTurn, detail })`、`currentTurn`、`onChange`（只给界面，可能丢）都有，`in-project` 要用。
- 事件带着发生时的事实，晚交付也不变。撞额度的 `turn_ended` 自己带着计划（`limit`）。`recovery_failed` 带 `reason`、`retryable`、`inputs`。
- 进程没了之后：`lost`、`halted` 的，在工作而且开着自动送话（`autoInput`）的自己回来；`failed` 的不自动恢复，再有输入时回来。Router 的会话关着自动送话。
- 会话怎样算死的（`dead`），比写这份 spec 时多了几种：
  - 没启动起来（`start_failed`）。Coordinator 的会话不带 `retryStart`（那是给 Issue 的，目录不在时不标死），所以目录不在也是死的。
  - 要回来而 harness 明确说恢复不了（`recovery_failed`，`retryable` 是假）。
  - 设备上没有这条会话的记录（设备库丢了、换过）：代理替设备说话，补一条 `ended`（`lost`）和一条 `recovery_failed`（`reason` 是 `start_failed`，`retryable` 是假），清单里连没发出去的命令也列上。
  - 设备拒绝了 `open`：代理报 `start_failed`。
  - 升级前留下的旧会话：Server 升级时已经把带着它们的 Coordinator 都 end 了（`apps/server/src/domain/coordinators.ts` 的 `endUpgraded`）；reopen 之后它们是死的。
- `retryable` 是真的 `recovery_failed` 也多了几种：5 分钟内恢复过、自动恢复关着之外，还有启动超时（`start_timeout`）、MCP 没连上（`mcp_not_connected`）、Agent 没应答（`agent_timeout`）、设备上没有 Server 的地址（`no_server_url`）、Claude API 被挡着。这些会话都还能用。
- 设备够不着 Server 的时候，带 MCP 的会话的启动和输入由设备自己留着不发（runtime-layering 的 D18），不报事件。Server 这边看到的是设备不在线。
- 任何输入送给一条在等额度的会话都算一次继续，到没到点都一样。连着撞到第四次，计划是要人来管（`rearm_cap`）。
- 会话包只让同一条 harness 会话回来，换一条新的是使用者的事。
- Claude 的暂停只是发命令之前的一道门（D233）：没有哪条会话要人批准。

**别的**

- 总 plan 的 K12：到点时间都是数据里的一列，`tick` 由 host 每隔几秒调，测试带着假时间调。
- 通知：`crd_notices` 里只有记录，没有投递（KI-149）。
- `PROTOCOL_VERSION` 是 29，`API_VERSION` 是 94。

**10b 开工时的现状**（2026-12-11，10a 做完之后；上面几段是 10a 开工前写的，下面只列 10b 要用到、和上面不一样的）

- `tick`（`control/kick.ts`）：先重试附件、查回复里的文件；Router 是 `idle` 而有话该送的看一眼；Router 不是 `idle` 的每个 `open` 的 Coordinator 各一个事务跑 `control/router-clock.ts`。`src/clocks/` 这个目录还没有。host 的定时器默认 1 秒一次。
- 通知：`store.ts` 的 `recordNotice(tx, { coordinatorId, event, ref, occurrence, payload, at })`，带 `.onConflictDoNothing()`。`NoticeEvent` 是 `question`、`router_stopped`。提问时每组记一行（`recordQuestionNotice`）：`ref` 是组里第一题的短 ID，`occurrence` 是 1，内容是 `question`、`forWorker`、`askedEntry`、`count`。没有代码读这张表。
- Question：`crd_questions` 按 `asked_entry` 成组，`status` 是 `open`、`answered`、`cancelled`、`skipped`，变的时间在 `status_since`。一组一次提交（`components/questions.ts` 的 `saveGroupAnswer`），取消按题。没有记通知次数的列。
- Worker 的 state 在一处算：`reads.ts` 的 `workerDetails`（`workers/state.ts` 的 `workerState`，再加「替它问着 Question 的是 `waiting_user`」）。`waiting_user` 只有 `waitingFor: 'question'` 一种。没有 `stalled`。
- 会话包的 `get()` 给了停滞要的全部，都在副本上：
  - `lastOutputAt`：一个事件里有工具结果，或者有 `session_started`、`session_ended`、`turn_end`、`user_message`、`unrenderable_event` 之外的 item 时更新（`packages/sessions/src/ingest.ts`）；每次启动成功时清空。
  - `turnStartedAt`、`turnEndedAt`、`busySince`、`inTurn`、`backgroundTasks`；正在做的那一步是 `activity` 和 `activitySince`；`turnCount`；`contextUsage`；`replaying`（S1：设备连着、这次连接还没说 `sessions.synced`）。
  - 这些时间都是设备记的。
- 副本和事件是两条路。设备库的行一改就推给 Server（触发器记 `as_changes`），连着的时候副本跟得上。事件走 outbox，比副本晚：设备为了看 git 会扣几秒，断线时更久。`crd_worker_sessions.turns_seen` 是 Thread 已经收到的回合结束；副本的 `turnCount` 比它大，就是有回合结束的事件还在路上（10a 的送输入入口用的同一个比较）。
- `blocked(sessionId)` 说此刻够不够得着（`device_offline`、`claude_halted` 或空）。Coordinator 的 Router 和它的 Worker 都在同一台设备上（`crd_coordinators.device_id`）。
- reopen（`commands.ts`）不记时间；Thread 上有一条 `coordinator_reopened`。
- 工具：Router 的读写工具在 `tools/router-tools.ts`，Worker、Task、Question 的在 `tools/work-tools.ts`。没有 `set_reminder`、`cancel_reminder`，也没有 `interrupt_worker`。`read_status` 出自 `board.ts` 的 `boardStatus`，Router 的简报里的 Status 也是它。
- 接口：全貌（`packages/http` 的 `CoordinatorDetailVNext`）里 `reminders` 是占位的空数组；`CoordinatorWorkerObservation` 有 `activity`、`backgroundTasks`、`lastTurnEndedAt`、`contextUsage`，没有 `stalled`。页面的 `systemWords`（`apps/web/src/lib/coordinator-thread.ts`）遇到不认识的 `event` 会把它的名字原样写上屏。`API_VERSION` 是 96，`PROTOCOL_VERSION` 是 29。
- Server 造包时不传任何阈值（`apps/server/src/domain/coordinators.ts`），用的都是包的默认值。`stack up` 已经有 `--idle-timeout` 这种把一个设置传给 Server 的做法。

### 方案

三块：换 session 和简报；故障的自动处理；`tick` 里的几种时钟。它们都只读数据、按数据触发、留一条记录（纲领第 4 条）。前两块是 10a，第三块是 10b；10a 合入之后 `tick` 里只有 Router 的三样。

**两条贯穿的规则**

- **设备够不着时不写特例，只是不拿看不见的东西下结论。** 够不着是设备不在线，或者是 Claude 的会话而 Claude 被暂停了；这里不区分是哪一种。自动重试、换会话、额度到点、提醒、全局静默都照做，它们发出的命令由会话包留着，够得着之后发出去；Router 那时按第 5 期的规则是在等设备。只有两样跳过：Worker 的停滞和 Router 的回合超时。它们靠「多久没有动静」下结论，而够不着、旧事件还在补发时 Server 看不到动静。
- **每种时钟对每个对象，一次 `tick` 最多动一次；下一次的时间从这一次的 `now` 算。** 不从上一次原定的时间往后推，所以停机多久回来都不会连着补。加倍的间隔有上限（默认 24 小时）。

**`tick(now)`**

host 的定时器已经有了（`apps/server/src/runtime.ts`，间隔是 `agentSessions.tickMs`，默认 1 秒，0 是关掉，测试里自己调）：先调会话包的 `tick`，再调 `coordinators.tick()`，同步、不重入。这个先后只是让会话包刚认出的事早一点被看到；这一期的规则不靠它成立，测试里两种先后都跑。这一期不动定时器。

`tick` 的入口还在 `control/kick.ts`。时间取 `now ?? ctx.now()`（测试用 `test/support/world.ts` 的 `Clock`）。它依次做下面几样；这一期加的那一行对每个 `open` 的 Coordinator 各自一个事务，一个出了错记日志、不连累别的 Coordinator 和后面几样：

| 做什么 | 规则在哪 | 哪一步加的 |
|---|---|---|
| 重试还留着的附件（`deliverHeld`）、查回复里提到的文件（`checkReplyFiles`） | 第 9 期 | 已有 |
| 给空闲而有话该送的补一次「看一眼」 | 第 5 期 | 已有 |
| 会话丢了自动重试一次（`retriesByItself`） | runtime-layering 决定 9 | 已有，S5 删掉，并进下一行 |
| Router 的回合超时、自动重试、等额度到点（`control/router-clock.ts`，S5 新增） | 「Router 的故障」「Router 的额度」 | 10a |
| 提醒、停滞、空闲、Question、全局静默（`src/clocks/`，B1 起新增） | 「时钟」 | 10b |

`ended` 的 Coordinator 整个跳过。1 秒一次、每次对每个 `open` 的 Coordinator 读一行：Router 的那一行先只看 `crd_coordinators` 的 `router_state`，是 `idle` 的直接跳过，不读别的表。10b 的那一行要读每个 Worker 的会话，不是每次 `tick` 都跑，见「时钟」。

**换 session**

换的动作都发生在「要往这条会话里送东西」的那一刻，不单独发生：新会话的第一条输入总是简报加这一次要送的东西。没有东西要送就不换，一条只收到简报的新会话会白跑一个回合。

什么时候换：

| 谁 | 条件 | 还要它空着吗 |
|---|---|---|
| Router | 用掉的 token 超过 `switchTokens` | 要 |
| Router | 用户要求过换（`crd_coordinators.router_switch`） | 要 |
| Router | 重试的规则说换（第 5 期的表：没看到回合结束，或者会话不能再用了） | 不要 |
| `advisor` | Router 发话或 `@名字`，用掉的 token 超过派活阈值 | 要 |
| `advisor` | 用户要求过换（`crd_workers.switch_requested`） | 要 |
| `advisor` | 缓存过期了，而且用掉的 token 超过 `advisorCacheSwitchTokens` | 要 |
| 任何 Worker | 现在那条会话是死的（会话包的 `dead`） | 不要 |

- **「空着」**：会话包 `get` 给的 `working` 是假、`status` 不是 `starting`、`recovering` 是空。Worker 的还要 Thread 已经有它结束的每个回合（`turns_seen` 不小于 `turnCount`，审阅 A1）：副本先到、回合结束的事件后到（设备为了看 git 会扣一会儿），这时换掉，那个回复既不在简报里，事件到时会话也不是现在那条了。在回合里、收下了话还没出第一条消息、回合结束了后台任务还在跑、有话留着没发出去（代理把还没到设备的命令也算成 `working` 或 `recovering`），都不是空着。不空着时这一次照常送进现在这条，要求和条件都留着，下一次送东西时再看。停掉一条正在工作的会话会丢掉它手上的话和后台任务，换来的只是早一步省 context。
- **用掉的 token** 取 `contextUsage.usedTokens`。没有观测或只有估算时不按它换。`advisor` 派活默认固定 40 万，与窗口大小无关。窗口未知也用同一阈值，小窗口达不到这条线。直聊和交回总结忽略 `tokens`，让原会话能总结私下讨论的内容。交回后再派活时重新判断。
- **缓存过期**取会话包算好的 `promptCacheExpiresAt` 早于现在。读不出来就不按它换。 缓存和派活条件同时成立时先报 `cache_expired`，它也适用于直聊。
- **死的才换，`error` 不是条件。** Worker 的 `error` 里有两种：会话死了，和只是进程出错退出、还没有人给它发话。后一种再发话它会在原来那条会话里回来，上下文都在（D229）。
- **Router 的会话空不空着**也看：`in-project` 的 Router 可能正在一个不是 batch 引起的回合里。控制层不直接读会话包（K18），`describe()` 今天给 `contextUsage`，S6 加三样：`usedTokens`（读不出或者是估的就是空）、`idle`（上面说的空着）、`inTurn`（是不是在回合里，S7 的「自己开的回合进行时不送 batch」用）。

送东西的入口各只有一个，条件在那里查：

- Router：`control/delivery.ts` 的 `pump` 和 `retry()` 在决定 `deliver` 还是 `replace` 时（S6）。因为用户要求而换的，新会话的模式取 Coordinator 现在的设置；别的沿用原来那条的。「原来那条」读 `control/router.ts` 的 `lastRouterSession`，不读 `currentRouterSession`：程序放弃时已经把旧会话收掉了（见「收掉」），那之后没有现在的会话，上一条还在。
- Worker：给一个 Worker 送输入都经 `workers/sessions.ts` 的 `sendToWorker`，S3 往里加换会话。今天调它的只有 `message_worker`；它里面「会话死了就拒绝」（`dead_session`）那一处换成「换一条」，`open_worker` 之外又多了一条让它回来的路。直通那一批的 `say` 和 `flushDirect` 做出来时也经它，不另写条件。
  - `sendToWorker` 今天收的是 `host`，S3 改成收 `ctx`（换的时候要记 entry、要读选项），调用的人把这一次调用的 `seq` 也传进来。
  - `registry.ts` 的 `deliver` 是先 `sendToWorker`、后 `recordWorkerInput`，而这一次的 `router.call` 在处理函数跑之前就记下了。所以简报取「发给过它的话」时要排除这一个 `seq`，不然这一次的话会在简报里出现一次、后面原样再出现一次。

**换**是一个事务里的六步。Worker 的是一个新函数（`workers/switch.ts`，S3）；Router 的今天已经有一半：`router-harness.ts` 的 `replace` 做了第 2、4 步和送输入，S6 补上其余的。

1. 核对要换的还是「现在那一条」（登记的第几条没变）。不是了就什么都不做：另一处已经换过了。
2. 旧的会话还没结束就停掉（`sessions.stop`）；它是死的就不用。
3. 认下旧会话上没送出去的话（见下；只有 Worker 有这一步，Router 的输入是 batch，重试时整个重送）。
4. 在 `crd_worker_sessions` 或 `crd_router_sessions` 里记旧的结束（Worker 的另记 `ended_reason`）、登记新的一条；开新会话。
   - Worker：Agent、Provider、Model、Effort、目录、role 都用 `crd_workers` 上登记的那一份；启动参数还是 `workerComposer` 给的那一套（系统提示词的那一段、内置工具、MCP、`autoInput`），和开它时一样。
   - Router：用 Coordinator 的 `defaults` 里现在的那一份（`replace` 今天就是这样）。
   - Claude 运行方式的快照重新向 host 取（`host.claudeRuntime`）。
5. 送第一条输入：简报，加第 3 步认下的话，加这一次要送的东西。一条输入，一个回合。Worker 的 `origin` 是 `coordinator_brief`。
6. 把要求清掉（`router_switch`、`switch_requested`）；记一条 `system.event`，内容是 `{ event: 'session_switched', who, reason, from, to, error? }`：`who` 是 `router` 或者 Worker 的名字，`reason` 是 `dead`、`requested`、`tokens`、`cache_expired` 之一，`from`、`to` 是旧的和新的第几条。entry 的 `from` 列是 `system`，是谁只从内容里读。一次换只记这一条。
   - 因为会话死了而换的是参考用的（`expects` 是 `info`，Router 该知道这个 Worker 丢了上下文），带原始的错误；给 Router 看的文字在 `@vibench/prompts`，`composer/batch.ts` 的 `entryText` 为它加一支（不加的话它会把内容的 JSON 原样发给 Router）。
   - 因为 token、缓存、用户要求而换的只给用户看（`expects` 是空）。
   - Router 因为重试而换的**不记**这一条：那次停下已经有一条系统记录，再记一条只是重复（今天也是这样）。

事务提交之前不发任何命令（K11；会话包的 `open`、`send` 本来就只在事务里记下命令），所以途中 Server 重启，要么什么都没发生，要么新会话已经登记、启动命令由会话包接着发。

**旧会话上没送出去的话**。会话死了的那一刻，会话包把还没送出去的使用者输入记成失败，ID 列在 `recovery_failed` 的事件上，也记在会话行的 `recoveryFailed.inputs` 上。换的第 3 步从会话行读这份清单，不等事件：

- 清单里是输入 ID（字符串）。对得上 Coordinator 自己的 entry 的（`crd_entries.input_session` 是旧会话、`input_id` 是它），而且这条输入的 `origin` 是 `coordinator_router` 的，按原来的先后接在简报后面。直通那一批做出来之后，用户直通的输入（不带 `origin`）同样带。
- 文字取那条输入当初交出去的原文：会话包的 `inputText(sessionId, inputId, tx)`（S1 新增）。它就是当初交出去的那一段，Router 的话后面附的 Task、话里的路径都在里面。不从 entry 重拼。
  - 为什么要一个新的读取：`item()` 按 item 的编号读，而清单里有一种输入从来没变成 item。设备上没有这条会话的记录时，代理把 Server 上还没发出去的 `send` 命令也列进清单，它们的原文只在命令行里（`as_commands`）。`inputText` 两处都读：先副本里的 item，没有再读命令。
  - 读不到原文（`inputText` 返回空）的那一条不带，记一条日志，它留在简报的「发给过它的话」里、标着没送到。已经结束的会话的命令行 30 天后会被清掉；会话死了到换之间隔这么久的，就是这一种。
- `origin` 是 `coordinator_first_input`（开它时的那一整段）、`coordinator_brief`（上一次换会话时的简报加话）的**不原样带**：它们的原文里有身份的那一段或者一整份旧简报，贴在新简报后面是重复的。这两种的 entry 照样改指（见下一条），内容由简报给：开它时的那段话本来就在简报里、不压。上一次简报后面跟着的那几句是还没处理的话，放进「发给过它的话」会被预算压掉（审阅 A2）：照样接在新简报后面、不算预算，只是原文拆不回来（只剩简报加话的一整段），Router 的话按当初 `message_worker` 的拼法重拼，原话逐字、Task 取现在的内容。
- 带了的和上一条说的 entry，记的那条输入（`input_session` 和 `input_id`）都改指新会话的第一条输入；entry 的 `session_id`、`turn`（谁产生的）不动。几条 entry 指着同一条输入是允许的（没有唯一约束）：新会话这个回合的回复按 `workers/events.ts` 的 `inputLinks` 找回去，找到几条就指几条。
- 简报里「发给过它的话」不列原样带的那几条，也不列这一次要送的那一条：它们在后面原样出现一次。
- 清单里对不上 entry 的记一条日志，不带进新会话。会话包自己写的「接着做」「继续」（`origin` 是 `auto_resume`、`usage_limit_auto`）不该在清单里；漏进来的也是对不上的这一种。
- 结果不明的输入（`delivery` 是 `unknown`）不带：它可能已经被处理了。
- 没启动起来的会话（`start_failed`）没有这份清单：那几句话没送到，`workerEventEntry` 已经记了一条要 Router 处理的 entry 指着它们，Router 再发话时说的就是它现在要的。它们只出现在简报的「发给过它的话」里，标着没送到。

两条路都走这个函数，谁先到谁做：

- `recovery_failed`（`retryable` 是假）的事件交到时，这条会话还是这个 Worker 现在的那一条：换。代理替设备报的那一条（设备上没有记录）也是这一种，不另写。一条清单里的话都带不了、也没有别的要送，就只有简报加一句固定的「接着做」（文字在 `@vibench/prompts`）。`workerEventEntry` 今天为这种事件记的那条要 Router 处理的 entry，这一期起不记，由上面第 6 步的那一条代替；连着失败到线的那一次例外，见「Worker 连着失败」。
- 事件还没交到，先来了一条新的输入：送输入的入口看到会话是死的，换，第 3 步照样认下清单里的话，新的这一条排在它们后面。之后事件交到，这条会话已经不是现在的，`events.ts` 的 `onSessionEvent` 认领了就完（它今天就跳过不是现在那一条的会话）。
- 事件在 Coordinator `ended` 的时候交到：今天就是认领了不处理。reopen 之后会话还是死的，下一条输入走上一条路。

只换一次：新会话自己启动失败，是它的第一次启动，照今天的 `start_failed` 记成要 Router 处理的 entry，Worker 是 `error`。程序不会在 `tick` 里再给它换；Router（直通那一批起还有用户）再给它发话时才换。

不触发换的：

- `recovery_failed` 而 `retryable` 是真（「现状」里列的那几种）：会话还能用，今天的 entry 不变。
- 只是进程出错退出或者被杀（`failed`）：再发话时会话包让它回来。

这一期起「会话死了」不再是让 Router 换人的理由，三处文字跟着改（S3，文字在 `@vibench/prompts`）：`refusals.ts` 的 `dead_session` 不再从 `message_worker` 返回（归档的 Worker 等别的拒绝不变）；`worker.ts` 的 `workerEventText` 里 `start_failed` 和 `recovery_failed`（`retryable` 是假）的「This session is unusable」那两句，改成说明再给它发话会开一条新会话、带着简报。读全貌和 `list` 时 Worker 的 `error` 带的 `returnsOnMessage` 这一期起对死会话也是真（`workers/state.ts`）：再发话它会回来，只是换了一条。连着失败到线之后是假。

Router 的会话回不来走的是「Router 的故障」：那个 batch 的输入失败了，这次尝试没做完，重试时 `usable` 是假，会换一条。

手动的入口是两个命令：

- `switchWorkerSession(coordinatorId, name, 谁)`：只对 `advisor`。只记下要求，真正换在下一次送东西而它空着时。
- `switchRouterSession(coordinatorId, 谁)`，按 Router 那一刻的状态：
  - 还没开过会话：什么都不做（下一条本来就是新的）。
  - `idle` 而它的会话正在工作（`in-project` 的 Router 自己开的回合）：记下 `router_switch`；`pump` 看到记着它时不因为这个回合而等（S7 加的那个等），有 batch 要送就直接 `replace`。这是给「那个回合不结束」留的出路，见「风险与待定」。
  - 别的 `idle`、`processing`、`waiting`：记下 `router_switch`。在它生效之前因为重试换了会话的（会话丢了、回合超时、第二次自动重试），那一次换就是用户要的这一次：按 Coordinator 现在的模式开、记 `session_switched`（`requested`）、清掉要求（审阅 B2）。新会话没开出来的（host 给不出隔离的目录，`start_failed`）不算换过：要求留着，之后的重试照样按 Coordinator 现在的模式开，不回到原来那条的模式（复审 B2）。下一次往 Router 送东西时生效：`pump` 的新 batch；额度到点的接着送和手动重试（第 5 期的重试表这一期加一条：第 2 行「同一条会话里再送」之前先看 `router_switch`，记着就走第 3 行换会话）。在等设备、原来那条输入还留着的，等它发出去、那个 batch 做完之后的下一个 batch 才换。
  - `stopped`（原因不是 end）：先记下 `router_switch`，当场做一次换会话的重试：结束还开着的尝试，新的一次尝试用 `replace`，文字是简报、batch 的原文、已经做了的调用，模式取 Coordinator 现在的设置。新会话没开出来时同样保留请求。算一次人的动作（见「Router 的故障」）。
  - Coordinator 已经 `ended`：拒绝（`not_allowed`，和别的写一样）。
  - **判断的先后**：先看是不是 `stopped`（原因不是 end），是就当场换，不管有没有现在的会话。程序放弃时已经把旧会话收掉了，那时 `currentRouterSession` 和 `describe()` 都是空，先判「没有会话」的话「换一条会话再试」就点了没用。再看「还没开过会话」，用 `lastRouterSession` 是空来判（换过的、收掉的都算开过）。

命令返回它做了哪一种（`none`：还没开过会话；`next`：记下了，下一次送东西时生效；`now`：当场换了），接口原样给界面，界面据此写一句话（[web.md](web.md)）。`switchWorkerSession` 对不是 `advisor` 的、已经归档的 Worker 拒绝；已经要求过的再要求一次什么都不改。

拒绝要让 host 分得清。`host.ts` 的 `CoordinatorsError` 今天的 `refusal` 只有 `coordinator_ended` 一种，S3 加两种：`switch_refused`（`code` 是 `not_allowed`；不是 `advisor`、已经归档）和 `worker_not_found`（`code` 是 `not_found`）。Server 今天把 `not_allowed` 一律映射成 `coordinator_retry_refused`、把 `not_found` 一律写成 Coordinator 不存在，S8a 按 `refusal` 分开。

**简报**由 Composer 从数据拼（`composer/brief.ts`，S2 新增），文字在 `@vibench/prompts`（`src/coordinator/brief.ts`，S2 新增），内容按 `foundation/12`「简报」的表。表里「用户发给过它的话」「用户在 Worker 的会话里说的话」要到直通那一批才有数据，这一批的取数照写，取出来是空的。「还没到点的提醒」10b 才有。

Worker 的两种简报最前面是和开它时一样的那一段：它是谁（`workerFirst` 用的 `identity`）、别的 `active` 的 Worker 的名单。新会话什么都不知道，这一段和开 Worker 时用同一个函数拼，不算进预算、不压。

| 给谁 | 内容 |
|---|---|
| Router | Status（和 `read_status` 读到的一样，不带最近的 entry；含还没到点的提醒）；Thread 上这个 batch 之前最近若干条 entry 的原样内容（按送给 Router 的规则截断），更早的每条一行。用户的话、用户的回答和 `advisor` 的回复不管多早都留全文。不带 `worker.call`、只给用户看的记录（含用户在 Worker 的会话里说的话和只由它引起的回合，D246）、作废的话（`held` 是 `dropped`）；连着的内置工具调用合成一行，不占「最近若干条」的名额 |
| Worker（`advisor`） | Router 和用户发给过它的话；Status（Worker 的 `read_status` 读到的那一份）；`open` 的 Flag；没做完的 Task（含内容）；Decisions；做完和放弃了的 Task；它之前各条会话里的回复：最近若干条留全文，更早的每条一行 |
| Worker | 手上的 Task（含内容）；Router 和用户发给过它的话；它上一条回复 |

简报里的 Task 都用 `read T<n>` 的样子：内容加最近 10 条 note（D293，2026-12-03），换了会话的 Worker 拿得回自己和别人记过的进度。「做完和放弃了的 Task 只留一行」时，那一行带最新一条 note。

Worker 没有 `charter`（D282，2026-12-03）。开它时的那段话代替了它在简报里的位置：没有 Task 的 Worker、`advisor` 管哪个问题，只写在那里，所以它和手上的 Task 一样不压。

预算（`briefBudgetChars`，默认 4 万，按 Unicode 的码点数）只管简报这一段。这一次要送的东西（batch、认下的话、已经做了的调用）不算在里面，也不截。超出预算时按下面的先后压，压到够为止；每一种里从最早的压起，省掉了多少条在原处写一行。

| 给谁 | 先后 | 不动的 |
|---|---|---|
| Router | 先删较早的 Router 工具调用（含合并的内置调用），再删其他较早的单行记录。依次压成一行的有较早的 `advisor` 回复、最近记录中的非用户记录（暂留最新一段全文，含用户记录在内合计不超过扣除 Status 后预算的一半）、较早的用户消息和回答。仍超时，先压暂留的非用户记录，再删非用户记录，再压最近的用户消息和回答，最后才删用户记录。省略时标明条数、编号有空缺、可用 `list` 查。 | Status |
| `advisor` | 做完和放弃了的 Task 只留一行 → 更早的回复整条去掉 → 发给过它的话（开它时的那段除外）从最早的压成一行、再整条去掉 → Decisions 较早的只留一行、再整条去掉。去掉的都写明条数；回复、Task、Decisions 用 `list` 和 `read` 可以读，发给它的话读不回 | 开它时的那段话、Status、`open` 的 Flag、没做完的 Task |
| Worker | 发给过它的话（开它时的那段除外）从最早的压成一行、再整条去掉，写明条数（它读不了 Thread，不写怎么回读）→ 上一条回复按截断的规则截 | 开它时的那段话、手上的 Task |

- 「不动的」里单条过长的（一个很大的 Task、一段很长的开它时的话）也不截：它们是这条会话干活的依据。因此简报可以超过预算，预算管的是历史。
- 简报里每一条内容自己的截断和 batch 里的一样（host 的截断上限，默认 6000；每条 entry 怎么写用 `composer/batch.ts` 的 `entryBody`、`entryLine`，不另写一套）；用户的话不截。带附件的 `user.message` 用 `@vibench/prompts` 的 `renderWithAttachments`（`src/coordinator/artifacts.ts`）换成带路径的文字（附件没送到的照原文），`entryBody` 已经这样做了。
- 「最近若干条」是 `briefRecentEntries`（默认 30）。
- `composer/attempt.ts` 的 `attemptText` 在 `replace` 时放的那一份 Status 换成这里的 Router 简报（S6）。取 entry 的截面还是「这个 batch 的第一条之前」（`statusBefore` 今天就是这个截面），重试几次都一样，不会把 batch 自己的话和上一次尝试的调用夹进历史。
- 简报里的 Status 就是 `board.ts` 的 `boardStatus` 给的那一份（Router 的和 Worker 的各一种），Task 用 `boardRecord` 给的 `read T<n>` 的样子。`boardStatus` 今天总带最近 10 条 entry（`components/status.ts` 的 `statusView`，`RECENT_ENTRIES`）；简报自己有「最近若干条」，S2 给它加一个不带这一段的选项，`read_status` 照旧带。
- `composer/` 不许碰会话包、不许引用 `workers/`（`test/boundaries.test.ts` 守着）。简报里「发给过它的话」哪几条标着没送到，要读输入的送达状态，这由调用的人（`workers/switch.ts`）查好、连同要排除的 `seq` 一起当参数传给 `composer/brief.ts`；Router 的简报不用读会话。
- Router 的简报里「连着的内置工具调用合成一行」认的是内容里的 `builtin`（形状见「数据变动」，S2 就定下来，S7 才有这种 entry；S2 的测试直接往库里插这种 entry）。
- `origin`：Worker 的带简报的第一条输入是 `coordinator_brief`，不管后面跟的是 Router 的话还是用户直通的话（这条输入不再是用户原样写的那一段，时间线上要看得出是程序拼的）。Router 的还是 `coordinator_batch`。`packages/http` 的 `MessageOrigin` 加这一种（S8a）。

**Worker 的进程没了**。会话包按原因分（第 4 期「进程没了之后」），这一期不改那张表，只接它的结果：

| 发生了什么 | 会话包做的 | Coordinator 做的 |
|---|---|---|
| Dispatcher 崩了再起来（`lost`）、被 Claude 的暂停停掉（`halted`），Worker 在工作 | 自己让它回来，送「接着做」，交出 `recovered`。够不着的时候在队列里等 | 第 6 期：记一条参考用的 |
| Dispatcher 正常重启（实时报来的结束） | 等它的下一次连接，对完账再让它回来 | 同上 |
| 只是这个 Worker 的 Agent 进程出错退出或者被杀（`failed`） | 不自动恢复。再有输入时回来 | 第 6 期：记一条要 Router 处理的，写明再给它发话它会回来。Router 定：发话、换人、还是不管 |
| 要回来而回不来（`recovery_failed`，`retryable` 是假） | 这条会话是死的 | 这一期：换一条，见上 |
| 设备上没有这条会话的记录（设备库丢了、换过） | 代理替设备补一条 `ended`（`lost`）和一条 `recovery_failed`（`retryable` 是假），会话是死的 | 同上一行，不另写：前一条 `ended` 是 `lost`，照今天记一条参考用的 |
| 要回来而暂时回不来（`recovery_failed`，`retryable` 是真：启动超时、MCP 没连上、Claude API 被挡着等） | 会话还能用，再有输入时再试 | 今天的 entry 不变，不换，不算连着失败 |
| 设备够不着 Server | 设备自己把启动和输入留着（D18），不报事件 | 什么都不做：Server 看到的是设备不在线 |

**Worker 连着失败**（D281，借鉴 Orca 的重试熔断，见 `kb/docs/coordinator/vs-orca/`）。上面几条路都会让 Worker 再回来；它要是每次都起不来或者一跑就崩，Router 照着「再给它发话它会回来」做下去，就是一个没有尽头的循环，用户看不见。数次数没有判断的成分，归程序（纲领第 4 条）。

- **算失败的**：这个 Worker 的一条会话没启动起来（`start_failed`，含换会话之后新会话的第一次启动）；Agent 进程出错退出或者被杀（`failed`）；要回来而回不来（`recovery_failed`，`retryable` 是假）。`failed` 的那一种只算不是使用者要它停的（事件的 `lastEnd.stopRequested` 是假）：归档、换会话时停旧的那条，原生的结束原因也可能是 `failed`。**不算的**：`lost`、`halted`、额度、设备够不着、被打断、被停掉（归档、换会话时停旧的那条）。这些不说明这个 Worker 坏了。
- **记账**：`crd_workers.fail_streak`。处理上面三种事件的那个事务里加一；这个 Worker 有一个正常结束的回合（`worker.turn_end`）时清零。Worker 在回复里说自己做不下去，也是正常结束的回合，清零：Orca 也不把 worker 自报的失败算进熔断。
  - 「正常结束」只指回合的 `outcome` 是 `completed`。`worker.turn_end` 这种 entry 出错、被打断、撞额度的回合也记，那几种不清零（也不加一）。
  - **会话死了的那一次不能漏记**。代理是先把副本上的 `dead` 改成真，事件之后才交到。已经失败两次的 Worker，第三次是会话死了、事件还没交到时 Router 又给它发话：送输入的入口看到的是「死了、还没到线」，会直接换一条，迟到的事件因为不是现在那一条被跳过，这一次就没算，D281 被绕过去了。所以每条会话记一个记号 `crd_worker_sessions.death_counted`：处理 `start_failed`、不能再试的 `recovery_failed` 时加一并标上；送输入的入口看到现在那条是死的、还没标的，先替它加一并标上，再看到没到线。到线了就照下面的拒绝，不换。进程出错退出（`failed`）同样会先出现在副本上：同一条会话可以失败几次，按运行各算一次，`failed_run` 记计过的那次运行，事件和入口谁先到谁计。出错退出之后设备又丢了这条会话（代理把它标成死的，`lastEnd` 和 `endReason` 留着），是两次失败，事件那边也是 `ended` 和 `recovery_failed` 各计一次，入口照样两样都计（复审 R4）；副本上的 `lastEnd` 只在它是最后一次运行的（`runSeq` 相同）时才算这次运行的出错退出。
  - **提前计要等回合到齐**（审阅 A3）。死亡或出错退出之前如果还有一个回合结束的事件没到，那个回合可能是正常结束的，前面的次数要先清零；入口不知道它怎么结束，提前计会把没到线的报成到线。所以入口只在 Thread 已有这条会话结束的每个回合时（`crd_worker_sessions.turns_seen` 不小于副本的 `turnCount`）才提前计；否则不计、不换、不送，**拒绝这一次**（`worker_settling`：记录还在路上，等它到了再决定要不要重发），会话死了的和只是出错退出的一样（KI-158）。不先发：发了就把进程拉起来了，再死一次时入口可能在旧的退出记账之前就换掉会话，那次退出就漏了。原来会话死了的那种先收下、换会话时带过去（复审 R3 的做法），会把后到的更正排在旧话前面（F1），到线时又对 Router 说了「已排队」却没送（F2），删掉了。
    - **拒绝欠 Router 一次叫醒**（KI-158，复审 R3 的要求）：被拒的调用的 `seq` 记在这条会话上（`crd_worker_sessions.settling_refused`）。这条会话之后第一条要 Router 处理或回复的记录（`expects` 是 `act` 或 `reply`：正常结束的回合、出错退出、到线的失败），或者从这条会话换出去的那条 `session_switched`（死了换的，或者之后入口自己换的；这时它发给 Router，`expects` 抬成 `act`：旧会话之后的记录不再给 Router），在内容里带上这几条（`settlingRefused`，文字是「Not sent: #7 … Decide now whether to send again.」），同一个事务里清掉，所以只叫一次。只是参考的记录（被打断的回合、自动等的额度）不叫、不清。之后再有话送过入口不清记号（审阅 B1）：认不出它是在重发被拒的哪一条，两个 Task 被拒、只重发了一个时，清掉就丢了另一个。Router 多看到一个已经重发过的编号可以接受，漏掉一个不行。Worker 归档之后它会话的记录不再给 Router，记号留着也不会再叫。Coordinator 结束期间到的记录只认领、不记 entry，重开之后也不补叫醒：重开之后这条会话可能再也没有下一条记录，被拒的话要等 Router 自己想起来或用户提醒（审阅 S1，有意接受）。
    - 会话死了而记录先到的这种，恒有一条记录叫醒：设备丢库时代理只补 `recovery_failed`（副本已经是 `ended` 的不补 `ended`），它没到线就换会话（上面那条抬成 `act` 的 `session_switched`），到线就记要 Router 处理的那条。
  - **终局的记录补计副本上留着的出错退出**（KI-158 的 F3）：设备在推完出错退出的副本、还没交出那条 `ended` 时丢了库，代理留着副本上的 `endReason` 和 `lastEnd`，只补一条 `recovery_failed`。处理 `start_failed`、不能再试的 `recovery_failed` 时，先照入口的判断（`uncountedExit`：副本上最后一次运行的非主动出错退出、`failed_run` 还没记它）补计这次退出，再计死亡。事件那边和入口对同一份副本得出同样的次数。
  - **到线报在哪条记录上**：一条出错退出的记录到的时候，入口可能已经把这条会话更晚的失败（它的死亡、之后一次运行的出错退出）先计了。到线按「到这次失败为止」的次数判断，减去那几次，免得退出和死亡两条记录都报到线。
  - 事件在 Coordinator 结束时也照样记账（只是不记 entry、不换），重开之后不用入口替它补。
- **到线**（`fail_streak` 达到 `workerFailureCap`）：
  - 到线的那条要 Router 处理的 entry（第 6 期记的那几种）后面多一句，说已经连着失败了几次、程序不会再让它回来。文字在 `@vibench/prompts`。
  - 之后 `sendToWorker` 对 Router 的话（`message_worker`）拒绝：不让它回来，也不换会话。拒绝的文字写明下一步：连着失败了几次、最近一次的原因；把这件事告诉用户（第 9 期起是提 Question）；不要再给它发话，也不要另开一个 Worker 做同一件事，除非用户这样要求。最后这半句是提示，不是机制（纲领第 1 条）：程序不去认「同一件事」。
  - 不另发通知：Router 提的 Question 就是通知，PRD 5.8 的四种不变。
- **人的动作清零**：用户在它的会话里说话（直通那一批的 `say`，含归档之后重新启用，D244），照常送达、照常让它回来，同一个事务里把 `fail_streak` 清零。之后程序又有三次机会，和 Router 停下之后用户手动重试一样。
  - **这一批没有这个入口**（直通还没做）。到线的 Worker 一直是 `error`、标着到线，直到 Router 归档它。用户能做的是告诉 Router 另开一个 Worker 接手（拒绝的文字允许「用户这样要求」时另开）。清零的那一行代码和它的测试留给直通那一批，这一批不为它另加入口（D281 定的是「用户在它的会话里说话」，改成别的动作要重新定）。
- 到线的那一次失败如果是「要回来而回不来」：不自动换会话（换了也只是再失败一次），照今天记那条要 Router 处理的 entry，后面带上到线的那一句。
- 全貌的 Worker 上带 `failStreak` 和有没有到线（`failing`）。state 还是 `error`，`returnsOnMessage` 是假；界面据此写明这个要人来管（[web.md](web.md)）。

**Router 的故障**。第 5 期的状态和重试的表不变，这一期加「谁来点重试」。Router 的操作都经第 5 期的那个接口（K18），时钟的代码不直接碰会话包。都在 S5。

今天已有的「会话丢了自动重试一次」（`retriesByItself`，`pump` 和 `tick` 里各一处）整个删掉，换成下面存下来的次数。`pump` 不再自己重试：停下之后的第一次自动重试由下一次 `tick` 做（间隔 1 秒），不靠事件处理完的那一眼。今天 Router 第一次启动就失败、要用户手动点重试的那种（KI-151：Server 在它启动时重启，`start_failed` 或 MCP 没连上）也归这里：第一次自动重试按表是换一条会话。

- 自动重试的次数记在 batch 上（`crd_batches.auto_retries`）。`tick` 看到 Router 是 `stopped`、原因不是 end、没有标「程序已经放弃」（`router_reason.final`）：
  - 原因是「不确定送到没有」：从进 `stopped` 起先等一段宽限（`uncertainGraceMs`，默认 60 秒），它的回复到了就照常记上（第 5 期）；过了宽限才往下。过了宽限、会话包已经把它的输入明确归到一个结束了的回合（`input().turn` 有值，不是推断的）：那个回合结束的事件正在路上，接着等，不重送（Router 接口的 `replyOnItsWay`；审阅 B1）。只是推断的照常往下：那个事件交到时只记成不属于任何 batch 的回复。
  - 还没自动试过：照 `retryRouter` 的表做，次数加一。
  - 试过一次：`replace`，不管表怎么说，次数加一。
  - 这两步在设备够不着时照做：新的尝试的输入由会话包留着，过了宽限 Router 进 `waiting`，够得着之后发出去。Router 的回合进行到一半被 Claude 的暂停停掉，走的就是这条路，用掉一次。
  - 试过两次：标上 `final`；旧会话还在就停掉并结束它的登记（见下「收掉」）；记下要发一次「Router 停下了」的通知（见「通知」）。之后只有人的动作能让它动。
  - **试过两次的不等 `tick`**（审阅后改）：一次尝试失败（`delivery.ts` 的 `createReports().failed`，原因不是额度）时，这个 batch 的 `auto_retries` 已经是 2 的，在记失败的同一个事务里就标 `final`、收掉、记通知；那条 `router_stopped` 的系统记录里的原因也带着 `final`。只有「不确定送到没有」的留给 `tick`：它要先等宽限，宽限过了、次数也用完了，由 `tick` 标。不这样做的话，Router 会有一秒是「停下了、次数用完了、还没标放弃」，界面上闪一下「马上自动重试，第 3 次，最多 2 次」；而且通知会比停下晚一拍。通知的规则不变：还是标 `final` 的那个事务里记一行，`ref` 是那条系统记录的 `seq`。
- **人的动作**（手动重试、Router 停着时手动换会话）把 `final` 清掉、`auto_retries` 归零：人看过了、推了一把，之后再失败，程序重新有两次。reopen 也是人的动作：它重送 end 时处理到一半的那个 batch 的时候，把这个 batch 的 `auto_retries` 归零。end 之前就停着的（带不带 `final`）reopen 不动，照旧等用户重试：还没标 `final` 的，end 在它的事务里标上，所以 reopen 之后、Server 重启之后 `tick` 也不自己试（审阅 B5）。10a 之前的版本 end 时不标：那时 end 掉、Router 停着而没有 `final` 的行，由 reopen 在它的事务里补标，不改迁移（复审 B5）。这里不记通知：end、reopen 都是用户自己在操作；reopen 之后 `routerNeedsUser` 为真，界面照「要你处理」显示。
- 原因是 end 的不自动试（第 9 期由 reopen 处理）。`waiting` 不在这里：等设备的不用管，等额度的见「Router 的额度」。
- batch 做完了，它的计数就没有意义了；计数是记在 batch 上的。
- **回合超时**。`tick` 看到 Router 是 `processing`、有还开着的尝试，问 Router 的接口这次尝试是不是超时了（`overdue(tx, 尝试, now)`，这一期加的；要读会话包的几样，所以放在接口那一边）。下面都成立才算：
  - 这次尝试的输入已经交给了 Agent，从那时起超过 `routerTurnTimeoutMs`。交出的时间是会话包 `input(sessionId, inputId).sentAt`（尝试上记着 `router_session` 和 `input_id`）；它是空（输入还只是 Server 上的一条命令，或者设备留着没发）就不算。这个包的实例造得比它晚的（Server 重启过），从实例造出来的时间起算：停机期间它可能早就做完了，回复还在同步的路上，所以重启之后重新给它一整段。
  - 这条会话的设备够得着（`sessions.blocked` 是空），而且副本是新的（`get().replaying` 是假）。`replaying` 今天在代理里恒为假，S1 让它在「设备连着、这次连接还没对完账」时为真：设备断线半小时再连上的那一两秒里，副本还是断线前的，回合其实早结束了。
  - 这条输入还没有归属（`input().turn` 是空）。有了归属说明处理它的回合已经结束、入了库，事件正在交付，等它就是。
- 超时在同一个事务里办完，不留给下一次 `tick`：这次尝试记成没做完（原因是新的一种 `turn_timeout`，没看到回合结束）；和别的路径进 `stopped` 一样先记一条 `router_stopped` 的系统记录；还有自动的次数就当场 `replace`、次数加一（Router 在这个事务里从停下回到处理中，Thread 上留着那条记录，界面写成「已重试」）；没有了就标 `final`、收掉旧会话、记下通知（通知的 `ref` 是那条系统记录的 `seq`）。
  - `turn_timeout` 加进 `types.ts` 的 `FailReason`（`RouterStop` 跟着有），`packages/http` 的 `CoordinatorRouterReason.code` 加这个取值（S8a），界面的说法是「这一轮太久没有结束」（[web.md](web.md)），`kb/docs/glossary.md` 同一个提交里加。两种都让旧会话当场不再是「现在那一条」，它迟到的工具调用在 `callTool` 第一步被拒绝，不会带着空的 batch 去改数据。`in-project` 的会话在被换掉或收掉之前，先读到会话包现在的回合（`currentTurn`；已经结束、事件还没到的回合也读，它们的事件之后不再处理），这次尝试的输入所在那一回合（会话包明确归的；还没有就是正在进行的那一回合）的内置调用填给这次尝试，推断的、归不了的不填，之后再来的不读（审阅 B4、复审，[coordinator-interactions.md](coordinator-interactions.md)「`in-project` 的 Router」）。
- **收掉**是 Router 接口上这一期加的另一个操作 `retire(tx)`：停掉现在的会话，并在 `crd_router_sessions` 上记它结束。之后 Router 没有「现在的会话」；下一次尝试没看到回合结束，按表是 `replace`，它开一条新的、带着简报。`replace` 在没有现在的会话时只是少了「停旧的」那一步。

**Router 的额度**。Router 的会话关着自动送话：额度到点时会话包什么都不做，也不报告。什么时候接着送由这里定。

- 进：Router 的回合以撞额度结束。计划就在那条 `turn_ended` 的 `limit` 上，处理这一个事件的事务里一步写进 `router_reason`：原因是等额度，`until`（计划的 `continueAt`）、`resetsAt`、`manual`、`manualReason`、`rearms`。不等别的事件，所以没有「在等、但还不知道到几点」的中间状态。这一步第 5 期已经做了（`delivery.ts` 的 `failureReason`），这一期只在它旁边加记通知（见「通知」）。下面几条都是 S5 新做的。
- 到点：`tick` 认领的条件是 Router 是 `waiting`、原因是等额度、`manual` 是假、`until` 有值而且到了、当前的 batch 和上一次尝试还是撞额度的那一个。认领就是照 `retryRouter` 的表把那个 batch 接着送（那个回合的结束看到了，会话是好的，走的是在同一条会话里再送的那一行；记着 `router_switch` 时走换会话的那一行），Router 回到 `processing`，不计入自动重试的次数。
- end 不动「等额度、到几点」（第 9 期）。reopen 之后还是那个状态，到了点的第一次 `tick` 就认领，没到的接着等。
- 到点时设备够不着：照样认领。那句话由会话包留着，够得着之后发出去；Router 这期间按第 5 期的规则是在等设备。
- 和用户手动重试互斥：到点的认领是「Router 还是 `waiting`、原因还是等额度、还是那一次尝试」才动的事务，手动重试先提交的话状态已经变了，认领什么都不做；认领先提交的话，Router 是 `processing`，重试的命令用不了。用户在到点之前手动重试是允许的，照样送（第 5 期的重试表第 2 行）。
- 连着撞的次数不在这里算。任何输入送给一条在等额度的会话，会话包都算一次继续；又撞了，下一份计划的 `rearms` 加一。第一到三次撞都是自动的，第四次撞（`rearms` 是 3）起 `manual` 是真、原因 `rearm_cap`，和旧模块的 `planWait` 一样。这一期不另设上限，只照 `manual` 办。
- `manual` 是真的三种（`reset_unknown`、`beyond_horizon`、`rearm_cap`）：不认领，等用户重试。`router_reason` 上留着 `manualReason` 和已知的 `resetsAt`，全貌里读得出。
- Claude 被暂停不改额度的计划（第 4 期）。

**通知**。这一期有两处要通知用户：Router 变成要人来管的（10a），Question 等久了（10b）。两处都只在各自的事务里往 `crd_notices` 写一行，不调 host：事务回滚了，这一行跟着没有；提交了，它就在库里。投递（按订阅记账、发之前核对还成立、过期）不在这一期，这一期不读这张表（KI-149）。

写这一行的函数今天只有 Question 的那一个（`store.ts` 的 `recordQuestionNotice`）。S5 把它拆成通用的 `recordNotice(tx, { coordinatorId, event, ref, occurrence, payload, at })`（`id` 在 Coordinator 里往上数，和今天一样），Question 那一个改成调它；`schema.ts` 里 `event` 的类型加 `router_stopped`（列是文本，不用迁移）。插入带 `.onConflictDoNothing()`：今天的那一个没有，同一件事写第二次会撞唯一键抛错，而「同一件事只写得进一行」要的是第二次什么都不做。

`router_stopped` 那条系统记录的内容（`delivery.ts` 的 `enter()`）S5 加两样：`batch` 和 `attempt`，是停下的那一次尝试。界面靠它判断这次停下之后有没有再试，不再拿时间去对（[web.md](web.md)）。

- **Router 变成要人来管**：「Router 是不是要人来管」是包里的一个函数 `routerNeedsUser(tx, coordinatorId)`（`src/attention.ts`，S5 新增），这一期写出来：Coordinator 还 `open`，并且 Router 是 `stopped` 而且程序不会再自己试（原因带 `final`；原因是 end 的不算），或者在等额度而计划是要人来管的。`ended` 的 Coordinator 一律是假：end 不动 Router 停着的状态和原因，不加这一条的话它 end 之后还算要人来管。它从假变成真的那两处各记一行：程序放弃、标 `final` 的那个事务；处理撞额度的 `turn_ended`、计划是 `manual` 的那个事务。例外是 end 和 reopen 给 end 之前就停着的 batch 标的 `final`：不记，那是用户自己在操作（见「Router 的故障」的人的动作）。`event` 是 `router_stopped`，`ref` 是记下这次停下（或者这次撞额度）的那条系统记录的 `seq`，`occurrence` 是 1。还在自动重试中的短暂停下、知道几点继续的等额度、等设备都不记。
- **Question 等久了**（10b）：见「时钟」，按组。`event` 是 `question`，`ref` 是组里第一题的短 ID，`occurrence` 是这一组的第几次通知：提问那一条是 1（第 9 期记的），再通知的从 2 起。10b 为了算下一次的时间会读这张表里 Question 的那几行，别的还是没有人读。
- 同一件事只写得进一行，靠 `crd_notices` 的唯一键（Coordinator、`event`、`ref`、`occurrence`）。

**时钟**（10b；2026-12-11 照 10a 之后的代码重写）

五种都在 `src/clocks/`（新目录，算控制层，`test/boundaries.test.ts` 跟着加）：`reminders.ts`、`stall.ts`、`idle.ts`、`questions.ts`、`quiet.ts`，入口是 `clocks/index.ts` 的 `runClocks(ctx, now)`。`control/kick.ts` 的 `tick` 在 Router 的那一样之后调它。

*怎么跑*

- **不是每次 `tick` 都跑**：每隔 `clockEveryMs`（默认 5 秒）跑一轮。上一轮的时间记在内存里、挂在 `ctx` 上（`tick` 是没有状态的函数；不放模块级的变量，同一个进程里几个包实例、`reopen()` 出来的新实例各记各的），没到就不跑；包刚造出来的第一次一定跑。停滞要读每个 `active` 的 Worker 的会话（代理读一条会话是四五次查询），阈值都是分钟，不值得每秒读一遍。内存里的这个时间只用来省读取，不是状态：丢了（重启）只是早跑一轮，每种时钟的下一次时间都在数据里（K12）。测试传 0，每次都跑。
- 一轮里对每个 `open` 的 Coordinator 依次跑提醒、停滞、空闲、Question、全局静默。每个 Coordinator 的每一种各自一个事务，出错记日志，只丢这一种的这一次，不连累别的。全局静默排最后：前几种刚记的 entry 它看得到（刚到点的提醒会叫醒 Router，这一轮就不算安静）。
- 要 Router 处理的都记成 `system.event`：`from` 是 `system`，`expects` 是 `act`，经 `control/thread.ts` 的 `appendEntry`（它登记「看一眼」，Router 空着就被叫醒，不空着就排着）。四种的内容见「四种系统记录」。
- 时钟不直接碰会话包，`test/boundaries.test.ts` 守着：`src/clocks/` 里不能出现 `host.sessions`，不能引 `workers/sessions.ts` 的 `workerSessions`，不能引 `@vibench/sessions`。它要的会话事实只有两个来处：
  - `reads.ts` 的 `readWorkers`（全貌和 Router 的 `list` 读的同一个）给每个 Worker 的 state、`replyInFlight`（B1 加）、`stalled`（B3 加）。
  - 停滞记 entry 另要的几样（最近一次输出的时间、在做哪一步、用掉的 token、是不是只剩后台任务、记号），由工作层的 `workers/stall.ts` 的 `workerStall` 给（B3）。它收 `host`，在工作层里面读会话。
- `readWorkers`、`readWorker` 的第一个参数从 `host` 改成 `Pick<Ctx, 'host' | 'limits'>`（就是 `composer/brief.ts` 的 `BriefCtx`，`board.ts` 的几处不用扩大它），末尾加一个可选的 `now`（ISO 字符串；不传就用 `host` 的现在）。`runClocks(ctx, now)` 把自己的 `now` 传下去：`tick(at)` 给了时间的时候，时钟和它读到的 `stalled` 用的是同一个时刻。这个改动在 B1，调它们的四处（`index.ts` 两处、`board.ts` 两处）一起改，B2 到 B4 并行时就不用各改一遍。
- 不看 Router 忙不忙：Router 停着、在等的时候记下的 entry 排着，它回来之后在一个 batch 里看到。只有全局静默的条件里有 Router。

*读设备副本的地方用哪个判断*

10a 在「事件和副本两份状态」上返工了很多轮：副本先到，事件后到，一处信副本、另一处信 Thread，就会矛盾。这一批每种时钟信哪一份写死在下面，实现时不在别处再拿另一份去对。

| 时钟 | 读副本的什么 | 读 `crd_` 表的什么 | 下结论用哪个 |
|---|---|---|---|
| 提醒 | 不读 | `crd_reminders` | 只看数据 |
| 停滞 | state 是不是 `working`、会话的 `status`、四个时间、`inTurn`、`backgroundTasks`；`blocked`、`replaying`。写进 entry 的 `activity`、`usedTokens` | 手上的 Task（只为写进 entry）；记账的三列 | 只信副本。停滞说的是「这个进程此刻有没有动静」，Thread 上没有这件事。副本不新（够不着、`replaying`）时不下结论 |
| 空闲 | state 是不是 `idle` 和从什么时候；`turnCount` | `turns_seen`；替它问的 Question；`reopened_at`；`idle_reminded_for` | 副本说空闲，而且 Thread 已经有它结束的每个回合（`turnCount` 不大于 `turns_seen`）才提醒。提醒是让 Router 定归不归档它，Router 得先看到它交了什么 |
| Question | 不读 | `crd_questions`、`crd_notices`、`reopened_at` | 只看数据 |
| 全局静默 | 各个 Worker 的 state；`turnCount`、`dead` | Router 的状态（`crd_coordinators.router_state`，不读 Router 会话的副本）、Task、Question、提醒、该送的 entry、`turns_seen` | Worker 的 state 信副本；另加一条「回复还在路上」算球在某处，补上副本和 Thread 之间的那一段 |

- **「够不够得着」「副本新不新」只有停滞看。** 设备离线时副本停在断线前。副本说空闲的 Worker 手上没有东西（不在回合里、没有后台任务、没有排着的话），断线期间它不会自己动，Server 这时也送不进话；所以空闲和全局静默照常算。它们叫醒 Router 的那个 batch 由会话包留着（Router 和 Worker 在同一台设备上），设备回来才送到，Router 这期间是在等设备。
- **「回合到齐了没有」是同一个比较**：副本的 `turnCount` 大于 `crd_worker_sessions.turns_seen`，就是有回合结束的事件还在路上。10a 的送输入入口已经在用（`workers/sessions.ts` 的 `uncounted`、`switchForInput`）。B1 在 `workers/sessions.ts` 里把它提成一个函数（那两处改成调它，行为不变），并让 `workerDetails` 给每个 Worker 多一个 `replyInFlight`：是 `active`、有现在的会话、这条会话不是死的（`dead` 是假）、而且有回合还没到齐。空闲和全局静默只读这个字段，不自己比。它只在包里用，不进 HTTP 的类型。
- 副本上的时间是设备记的，`now` 是 Server 的。只在主设备上跑（D234），是同一个时钟。

*提醒*

- 存在 `crd_reminders`（「数据变动」）。短 ID 是 `R<n>`，在一个 Coordinator 里从 1 往上数，取消了也不重用。
- 两个工具只给 Router（`tools/router-tools.ts`，`worker` 是假时才加），都算有副作用的调用（`sideEffect: true`）：Router 的回合出错重试时，它们在「已经做了的调用」里，不会再留一遍。
  - `set_reminder(after_minutes, text)`：`after_minutes` 是 1 到 10080（七天）之间的数，可以带小数；`text` 不能是空白，最长 500 个字符（码点）。到点的时间是调用那一刻加 `after_minutes`。返回 `R3` 和到点的时间。不设个数上限。
  - `cancel_reminder(id)`：只对还没叫过的。不存在的、叫过的、已经取消的都被拒绝，返回写明是哪一种（`@vibench/prompts` 的 `RouterToolRejection` 加三种）。
- 读：
  - `list` 的 `what` 加 `reminders`（只给 Router）：只列还没叫过、没取消的，按到点的先后，每条有 ID、到点的时间和那句话。
  - `read` 认 `R3`，哪种状态的都读得出（`board.ts` 的 `boardRecord` 加一支）。Worker 读 `R3` 被拒绝，和它读 `Q3` 一样说不存在（`tools/router-tools.ts` 的 `read` 里已有拦 `Q` 的那一行，照着加）。
  - Router 的 `read_status` 加一段还没到点的提醒：`boardStatus` 在不是 Worker 的那一支里单独拼，**不把 `reminders` 加进 `@vibench/prompts` 的 `boardGroups`**（`boardStatus` 对着 `boardGroups` 循环，Worker 的 `read_status` 也走它，加进去提醒就漏给 Worker 了）。一个没到点的提醒都没有时不写这一段，现有的 `read_status` 和简报的快照就不变。Router 的简报里的 Status 就是这一份，所以换了会话之后它还知道自己留过什么。
  - Worker 的 `list`、`read`、`read_status` 里没有提醒。`R` 不能写进 `links`（`ANY_ID` 不加它）。
  - `list`、`read`、`read_status` 的说明在 `packages/prompts/src/coordinator/work-tools.ts` 的 `readToolText`，Router 的那一份跟着加提醒。
- 到点：一轮里这个 Coordinator 的 `status` 是 `pending`、`due_at` 不晚于现在的提醒，合成**一条** `reminder_due`，逐个列出 ID、那句话、原定的时间；它们都标成 `fired`。合成一条，end 期间到点的几个在 reopen 之后才一定在同一个 batch 里（batch 有条数上限）。提醒正文在创建时限 500 个码点。batch、`read #序号` 和简报的整条记录都保留每条提醒的 ID、原定时间和全文，无论 host 的 `truncateLimit` 是多少（审阅 A1）。
- 到点和取消抢同一条：两边都是「还是 `pending` 才改」的事务，后到的那个被拒绝或者什么都不做。

*停滞*

`stalled` 是现算的，不存。算它的是工作层的一个纯函数（`workers/stall.ts` 的 `stallOf`），读全貌、Router 的 `list` 和 `tick` 都调它。它收副本上这条会话的事实、`blocked` 的结果、Worker 的 state、阈值和现在的时间，给三种结果之一，按下面的先后判断：

1. **看不见**：这条会话够不着（会话包的 `blocked(sessionId)` 不是空），或者副本不新（`get().replaying` 是真）。
2. **没有停滞**：Worker 的 state 不是 `working`，或者会话的 `status` 不是 `running`（启动中、排着队回来的那两段各有会话包的时限管着）。等额度的 Worker 是 `waiting_system`，落在这一条。
3. 算两道线，过了哪一道就是**停滞**，带着哪道线、起点和记号；都没过是没有停滞。

两道线的起点：

| 线 | 起点 | 过线 |
|---|---|---|
| 总时长（`turn`） | 在回合里（`inTurn`）：`turnStartedAt`。不在回合里而后台任务还在跑（`backgroundTasks` 大于 0）：`turnEndedAt`。别的情况没有这道线 | 起点到现在超过 `stallTurnMs` |
| 没有输出（`silent`） | `lastOutputAt`、`busySince`、`turnStartedAt`、`turnEndedAt` 里有值的最晚的一个 | 起点到现在超过 `stallSilentMs` |

- 「没有输出」取四个里最晚的：这四个都是这条会话上发生过的事（有了输出、收下了话、回合开始、回合结束），最晚的那个就是最近一次有动静。`lastOutputAt` 可能是上一个回合留下的，空闲了半小时的 Worker 刚收到一句话，`busySince` 是新的，不会立刻被算成半小时没有输出。回合结束了只剩后台任务的，起点不早于 `turnEndedAt`。
- 两道都过了按总时长那一道算。
- 记号：`turn:<会话 ID>:<起点>` 或者 `silent:<会话 ID>:<起点>`。它说这是哪一段停滞。「没有输出」的那种，有了新的输出起点就变了，是新的一段；「总时长」的起点在一个回合里不变，一直有输出也还是同一段，它抓的正是一直有动静的 Worker。

提醒的记账在 `crd_workers` 上：`stall_key`、`stall_count`、`stall_next_at`。`tick` 对每个 `active` 的 Worker：

- 看不见：什么都不动。设备上的进程一直在跑的，回来之后副本跟上，还是同一段、还过线，到了 `stall_next_at` 再提醒，间隔接着原来的。
- 没有停滞：三列有值就清掉，并登记一次变化通知（`ctx.changed`），页面跟着重读。
- 停滞，记号和 `stall_key` 不一样（新的一段）：记一条 `worker_stalled`，`stall_key` 记成新的，`stall_count` 记一。
- 停滞，记号一样而且到了 `stall_next_at`：再记一条，`stall_count` 加一。
- 上面两种记完之后，`stall_next_at` 都是同一个式子：现在加「阈值乘以二的 `stall_count` 次方」，不超过 `backoffCapMs`（阈值是过的那道线的；第一次就是两倍的阈值，`backoffCapMs` 配得比它小时第一次也封顶）。
- 停滞，记号一样、还没到：不动。

所以「没有输出」的那种，它有了输出就不再是停滞，再停住是新的一段，从头算。从「没有输出」变成「总时长」记号会变一次，之后的输出不再改它。

读取这一边：`reads.ts` 的 `workerDetails` 给每个 Worker 加 `stalled`（哪道线、起点；看不见和没有停滞都是空），调的是 `workerStall`，和 `tick` 是同一条路。现在的时间和阈值从 B1 改过的参数来（「怎么跑」）。Router 的 `list workers` 和 `read <名字>` 的结果里也带上（文字在 `packages/prompts/src/coordinator/board.ts`）。

*空闲*

对每个 `active`、state 是 `idle` 的 Worker（替它问着 Question 的是 `waiting_user`，不在这里）：

- 它的 `replyInFlight` 是真（现在那条会话有回合还没到齐）：这一轮跳过，不提醒，也不记成提醒过。
- 起点是下面几个里最晚的：state 的进入时间（`workerState` 给的 `since`）；替它问的 Question 里最近一个了结的时间（不是 `open` 的那些的 `status_since`）；Coordinator 最近一次 reopen 的时间（`reopened_at`）。所以等用户答完又空下来是新的一段，end 了两天再 reopen 不会第一秒就提醒一遍。
- 起点到现在超过 `idleRemindMs`，而且 `crd_workers.idle_reminded_for` 不是这个起点：记一条 `worker_idle`，把 `idle_reminded_for` 记成这个起点。这一列不用清，它只拿来和起点比。
- 空闲释放不改起点（进程释放之后 `quietSince` 还在），不会因此多提醒一次。
- 直接谈做出来之后，用户在和它谈的 Worker 的 state 是 `waiting_user`，自然不在这里；这一批不用为它写什么。

*Question*，按组（D305）

- 一组是 `asked_entry` 相同的那几题。组的 `ref` 是**整组**里编号最小的那一题的短 ID，哪种状态的题都算在内（提问时记的那一行用的就是它；只在 `open` 的题里取最小的话，第一题被取消之后 `ref` 就变了，和提问时的那一行对不上）。组里还有 `open` 的题，这一组就还在等。
- 记账不加列，从 `crd_notices` 推：读这个 Coordinator、`event` 是 `question`、`ref` 是它的那几行里 `occurrence` 最大的一行，得到「已经记过几次」（记作 n）和「上一次是什么时候」（它的 `created_at`）。一行都没有的（不该发生）按 1 次、时间取这一组的 `created_at`。
- 下一次的时间是这两个里晚的那个：上一次的时间加「`questionRemindMs` 乘以二的（n 减一）次方」（不超过 `backoffCapMs`）；`reopened_at` 加 `questionRemindMs`（没有 reopen 过就不看这一项）。
- 到了：调 `recordNotice`，`occurrence` 是 n 加一，时间是现在，内容是组里第一道还 `open` 的题的 `question`、`forWorker`、`askedEntry`、`count`（还 `open` 的题数），另加 `waitedMs`（从这一组提出到现在）。`types.ts` 的 `QuestionNoticePayload` 加这个可选的字段。
- 新的一行的时间就是现在，所以下一次从现在算，停机多久回来都只记一行。这一步合入之前提的、已经等了很久的组，第一轮各记一行，之后照加倍来；这一批不投递，多出的行没有别的后果（11b 上线时按它的期限了结）。
- 一组里的题都不再 `open` 之后不再看它。不叫醒 Router，不记 entry。
- 原来写的 `notify_count`、`notify_next_at` 两列不加：次数和时间 `crd_notices` 里已经有一份，再存一份就要保证两份一致。

*全局静默*

先看要不要查：Coordinator 有没做完的 Task（`todo`、`doing`、`submitted`）。没有：把记账的三列清掉，不查。

「球在某处」给成一个函数 `ballSomewhere(ctx, tx, coordinatorId)`（`clocks/quiet.ts`），返回成立的是哪几条；11b 判断「事情都停下来了」（D245）也用它。它分两层：一个纯函数 `ballOf(facts)` 收已经读好的事实（各个 Worker 的 state 和 `replyInFlight`、`open` 的 Question 数、`pending` 的提醒数、Router 的状态、`pendingForRouter` 的结果）、照下面的表下结论；`ballSomewhere` 只管查出这些事实再调它。规则的测试对着纯函数写，不用起会话。条件对着 `foundation/12` 的那几条，分成两类：

| 类 | 条件 | 怎么查 |
|---|---|---|
| 有人接着球 | 有 `active` 的 Worker 是 `working` | `readWorkers` 的 state |
| 有人接着球 | 有 `active` 的 Worker 是 `waiting_system` | 同上 |
| 有人接着球 | 有 `active` 的 Worker 是 `waiting_user` | 同上。今天只有替它问着 Question 的那一种（下一条也成立）；直接谈做出来之后用户在和它谈的那一种自动算进来，这里不用改 |
| 有人接着球 | 有 `open` 的 Question | `crd_questions` |
| 有人接着球 | 有没到点、没取消的提醒 | `crd_reminders` 里 `pending` 的 |
| 球在 Router 或者路上 | Router 不是 `idle`（在处理、在等、停下了都算：前一种球在它手里，后两种在系统或用户手里） | `crd_coordinators.router_state` |
| 球在 Router 或者路上 | 还有该 Router 处理的话 | `control/thread.ts` 的 `pendingForRouter`：`wakes` 是真，或者 `blockedBy` 有值（有一条话还在等附件传完）。作废的话（`held` 是 `dropped`）那个函数已经跳过：它永远不会送出去，算上的话出过一次附件失败的 Coordinator 就再也不会被叫醒 |
| 球在 Router 或者路上 | 有 Worker 的回复还在路上 | `readWorkers` 里有 Worker 的 `replyInFlight` 是真（`active`、现在那条会话不是死的、有回合还没到齐；B1 加的字段） |

- 「回复还在路上」是这一批加的，`foundation/12` 里没有单列：那里写的「有能叫醒它的、还没送给它的 entry」在会话搬到设备上之后多了一段，回合在设备上结束了、事件还没到 Server。这一段平常只有几秒；设备在回合刚结束时断线，可以很久。不加这一条的话，那时全局静默会说「没人在工作」，Router 可能照着再派一遍。
- 死的会话不算：它的事件可能永远不来（KI-158 的那种），算上的话这个 Coordinator 的全局静默就再也不响了。死会话的 Worker 是 `error`，本来也不是球在某处。

记账在 `crd_coordinators` 上：`quiet_count`（叫过几次还没有起色）、`quiet_next_at`、`quiet_entry`。`quiet_entry` 是一条水位：这一段安静是从 Thread 的哪一条 entry 之后算的，它之后再有要处理的 entry 就是有了动静。两处写它：第一次记下一次时间时记 Thread 那一刻最大的 `seq`；叫了 Router 之后记那条 `quiet` 的 `seq`。按先后：

1. **有人接着球**（那一类里任何一条成立）：三列清掉，这一轮到此为止。
2. **水位之后有了动静**：`quiet_entry` 有值，而 Thread 上有 `seq` 比它大、`expects` 是 `act` 或 `reply` 的 entry（用户说了话、Worker 交了回复、别的时钟到了点）。三列清掉，接着往下走（这一轮就按从头算的来）。按 `seq` 比而不看 Router 那一刻忙不忙：两轮时钟之间走完的一整个回合（用户说了一句、Router 几秒就答完又空下来）也看得出来，结果不随 `tick` 落在哪一刻变。
3. **球在 Router 或者路上**（那一类里任何一条成立）：这一轮不叫，`quiet_next_at` 清掉，`quiet_count` 和 `quiet_entry` 留着。Router 正在处理上一次叫它的那一条，就是这一种。
4. **都不成立**：
   - `quiet_next_at` 是空：记成现在加「`quietMs` 乘以二的 `quiet_count` 次方」，不超过 `backoffCapMs`。这时 `quiet_entry` 是空的话（第一段，或者刚清过），同时把它记成 Thread 现在最大的 `seq`（一条 entry 都没有记 0）；有值就不动。
   - `quiet_next_at` 有值而且到了：记一条 `quiet`，带上没做完的 Task 和各个 `active` 的 Worker 的 state；`quiet_count` 加一，`quiet_entry` 记这条的 `seq`，`quiet_next_at` 清掉。
   - 有值、还没到：不动。

所以 Router 被叫醒、看了、什么都没派，下一次在两倍的间隔之后；它派了活、或者用户插了一句，就回到一倍。

为什么第一段也要水位（审阅 B2）：没有的话，`quiet_count` 是 0 的那一段里 `quiet_entry` 是空，第 2 条查不了。设阈值 8 分钟，00:00 开始安静、记下 00:08；00:07:56 用户说了一句，Router 00:07:59 答完又空下来；时钟的两轮正好落在 00:07:55 和 00:08:00，中间的那个回合它没看见，00:08:00 就把 Router 叫醒了，离它答完才一秒。有了水位，00:08:00 那一轮看到水位之后有用户的那一条，清掉重记，下一次是 00:16:00。

原来还有一列 `quiet_since`（这一段安静从什么时候看到的），不加：它只在记 `quiet_next_at` 的那一刻用一次，之后没有人读。第一段要的「从哪里算起」由 `quiet_entry` 的水位担着，不另加列。

*reopen 时*（`commands.ts` 的 `reopen`，在它的事务里加两样）：记下 `reopened_at`；清掉全局静默的三列。别的不用动：

- 空闲和 Question 都拿 `reopened_at` 当起点之一。
- 停滞：end 时会话都停了，回来是新的一次运行，记号不一样。
- 提醒不动，期间到点的在第一轮合成一条。

*四种系统记录*（`types.ts`，B1 就定下来：B2 到 B4 记它们、各写给 Router 看的那几句，B6 写进 `packages/http`，B8 画）

```ts
{ event: 'reminder_due'; reminders: { id: string; text: string; dueAt: string }[] }
{ event: 'worker_stalled'; worker: string; session: number; line: 'silent' | 'turn'; count: number;
  since: string; lastOutputAt: string | null; activity: string | null; usedTokens: number | null;
  tasks: string[]; backgroundOnly: boolean }
{ event: 'worker_idle'; worker: string; since: string; tasks: string[] }
{ event: 'quiet'; count: number; tasks: { id: string; status: string }[]; workers: { name: string; state: string }[] }
```

- `id` 是 `R3` 这样的短 ID，`tasks` 里是 `T3` 这样的；`session` 是第几条会话；`since` 是那道线或者那段空闲的起点；`count` 是这一段里第几次提醒。多久了不存，读的时候拿 entry 的时间减 `since`。
- `usedTokens` 是估的或者读不出就是空。`backgroundOnly` 是回合已经结束、只剩后台任务。
- entry 的 `links`：`worker_stalled`、`worker_idle` 是 Worker 的名字和它手上的 Task；`quiet` 是没做完的 Task；`reminder_due` 是空。
- 给 Router 看的文字在 `@vibench/prompts`（`src/coordinator/clocks.ts`，新），`composer/batch.ts` 的 `entryText` 为这四种各加一支（不加的话它会把内容的 JSON 原样发给 Router）。文字只陈述事实：`worker_stalled` 写过的是哪道线、多久、在做哪一步、用了多少 token、手上的 Task；总时长过线而还在输出的写「已经跑了多久」，不写「停了多久」。

*界面*（B8；和 10a 的那一批一样，都是现有桌面页面上的小改动，不画稿、不过设计审阅，样子跟着旁边已有的；只做桌面。下面引号里的就是上屏的文字）

- **Workers 栏**（`features/coordinator/WorkersColumn.tsx`，文字规则在 `lib/coordinator-work.ts`）：`stalled` 不是空的 Worker，第二行开头写「停滞」，右边的时间用琥珀色（`ui/03-workers.md`，画框 ⑨）。分组不变，还在工作中那一组。
- **Worker 的会话的头部**：state 后面写「停滞 · N 分钟没有输出」（`silent`）或者「停滞 · 这一轮已经跑了 N 分钟」（`turn`），N 从 `stalled.since` 算到现在。
- **提醒的信息条**（D296，`ui/02-work.md`「头部」，画布没画，照文字做）：中间栏头部下面一条细条，全貌的 `reminders` 不是空才出现。一个时一行：时钟图标、到点的时间、那句话（「15:30　看 CI 跑完没有」）；几个时只写最近到点的一个，后面「还有 N 个」，点开在条下面列出全部，再点收起。只能看。底色和「等你回答」条一样。
- **Thread 上的四种系统记录**（`lib/coordinator-thread.ts` 的 `systemWords` 各加一支）：
  - `reminder_due`：一个是「提醒到点：〈那句话〉」，几个是「N 个提醒到点：〈第一句〉 等」。
  - `worker_stalled`：「〈名字〉 停滞：N 分钟没有输出」或者「〈名字〉 停滞：这一轮已经跑了 N 分钟」；有 `activity` 就接「，在做 〈那一步〉」。
  - `worker_idle`：「〈名字〉 空闲 N 分钟」。
  - `quiet`：「没人在工作，还有 N 个 Task 没做完」。
- 首页不动：停滞、空闲、没人在工作都是交给 Router 处理的，不进「要你处理」。
- 假 Server 和故事：`storybook/coordinator/project.ts`、`build.ts` 的投影跟着类型给 `stalled` 和 `reminders`；`pages/CoordinatorPages.stories.tsx` 加两个故事（一个停滞的 Worker；有三个没到点的提醒）。
- 测试：`systemWords` 四种各一条；`workerLine` 的停滞；信息条的文字规则（零个、一个、几个）写成纯函数、各一条；`apps/web/test/coordinator-fake-contract.test.ts`。动了中间栏的头部，在根目录跑一次 `pnpm test:stories`。

**选项**。都是 host 给的上限和间隔，有默认值，时间的单位是毫秒；测试直接传。和今天的截断上限、附件的重试间隔放在一处：`host.ts` 的 `CoordinatorsHost` 和 `DEFAULTS`，`context.ts` 的 `Limits`（10a 的几个由 S2 加，10b 的由 B1 加）。10a 没有在 `apps/server/src/config.ts` 加环境变量：十来个内部的阈值一个一个暴露出去，名字和单位就定死了。10b 加一个，见表下面。

| 选项 | 默认 | 步 |
|---|---|---|
| `switchTokens`：显式设置时仍同时覆盖 Router 和 `advisor` 的派活阈值 | Router 150000，`advisor` 400000 | 10a |
| `advisorCacheSwitchTokens`：`advisor` 缓存过期时换会话的 token 数 | 30000 | 10a |
| `briefRecentEntries`、`briefBudgetChars` | 30、40000 | 10a |
| `routerTurnTimeoutMs`：Router 的一个回合的时限 | 30 分钟 | 10a |
| `uncertainGraceMs`：不确定送到没有的宽限 | 60 秒 | 10a |
| `workerFailureCap`：Worker 连着失败几次之后要人来管（D281） | 3 | 10a |
| `stallSilentMs`：停滞，没有输出 | 12 分钟 | 10b |
| `stallTurnMs`：停滞，一个 turn 的总时长 | 60 分钟 | 10b |
| `idleRemindMs`：空闲的提醒 | 10 分钟 | 10b |
| `conversationIdleMs`：直接谈时 Worker 等用户的提醒 | 30 分钟 | 直通 |
| `questionRemindMs`：Question 第一次再通知 | 10 分钟 | 10b |
| `quietMs`：全局静默 | 8 分钟 | 10b |
| `backoffCapMs`：加倍的间隔的上限 | 24 小时 | 10b |
| `clockEveryMs`：10b 的五种时钟隔多久跑一轮；0 是每次 `tick` 都跑 | 5 秒 | 10b |

造包的时候校验：都是正数（`clockEveryMs` 可以是 0）；时长（以 `Ms` 结尾的，`clockEveryMs` 除外）不超过 100 年（`MAX_SPAN_MS`），再长的加到时间上算不出日期，那种时钟会每轮报错（审阅 A3）；`advisorCacheSwitchTokens` 小于 `switchTokens`。改了选项不重算已经记下的下一次时间，从下一次记的时候起用新的。12 分钟和 60 分钟出自 `foundation/12` 给的范围，10 分钟的空闲和 8 分钟的静默是它举的例子范围里取的；其余的是这一期定的起点。

**一个调阈值的环境变量**（10b，B6）：`VIBENCH_COORDINATOR_LIMITS`，值是一段 JSON，键是上表里的选项名，值是数；Server 启动时读一次，原样传给 `createCoordinators`。

- 为什么现在加：验收标准 19 要对着真实的 claude 看停滞、空闲、全局静默的提醒，默认值下每看一次要等 8 到 12 分钟，文字改一轮就要重等一遍；这些阈值本来也写明要按实测调，没有入口就调不了。
- 为什么是一个 JSON 而不是十几个变量：键就是包的选项名（`CoordinatorsHost` 已有的那几个），不另起名字、不另定单位；以后选项改名，这里跟着变，不留兼容。
- 只认上表里的十四个键。不认识的键、不是数的值、包的校验不通过：Server 启动时报错退出，写明是哪一个。不设就是默认值；live 不设。
- `stack up` 加 `--coordinator-limits '<JSON>'`，照 `--idle-timeout` 的做法传给 Server（B7）。
- 文档只写在 `kb/docs/stack.md` 和 `kb/docs/server-api.md`「Coordinator」里，说明它是给走查和调阈值用的。

**接口和试验台**（K14）

- 10a（接口和全貌在 S8a，试验台在 S8b；连同 Router 的模式一起，[coordinator-interactions.md](coordinator-interactions.md)「接口」里 `routerMode` 的那几行）。今天的路由都字面写在 `apps/server/src/http/app.ts`，转接在 `domain/coordinators.ts`，全貌的拼法在 `domain/coordinator-views.ts`，类型只在 `packages/http/src/coordinators.ts`。

  | 接口 | 成功 | 做什么 |
  |---|---|---|
  | `POST /api/coordinators/:id/router/switch-session`（新） | 200，`{ rev, summary, router, switched }` | `switchRouterSession`。`switched` 是 `none`、`next`、`now` |
  | `POST /api/coordinators/:id/workers/:name/switch-session`（新） | 200，`{ rev }` | `switchWorkerSession` |
  | `POST /api/coordinators` | 不变 | 请求体加可选的 `routerMode`（`isolated`、`in-project`，不给是 `isolated`） |
  | `PATCH /api/coordinators/:id` | 不变 | 请求体的 `title` 变成可选，加可选的 `routerMode`；两个都没给是 400 |
  | `GET /api/coordinators/:id` | 全貌加字段，见下 | |

  拒绝：Coordinator、Worker 不存在是 404 `not_found`；已经 `ended` 是 409 `coordinator_ended`（已有）；Worker 不是 `advisor` 或者已经归档是 409 `coordinator_switch_refused`（新的错误码，`message` 写明是哪一种）；`routerMode` 是不认识的值是 400 `invalid_request`。

  全貌里加的几样都出自包里读得出的函数，以后的汇总、推送和通知用同一份，界面不自己拿缓存和 token 去猜：

  | 字段 | 出自 | 说明 |
  |---|---|---|
  | `router.needsUser` | `routerNeedsUser(tx, coordinatorId)` | Router 是不是要人来管（定义见「通知」） |
  | `router.reason.final` | `router_reason` | 程序已经放弃 |
  | `router.autoRetries` | 处理中的那个 batch 的 `auto_retries`，没有就是 0 | 程序对这个 batch 自己试到了第几次 |
  | `router.switchRequested` | `crd_coordinators.router_switch` | 用户要求过换，还没生效 |
  | `router.session.mode` | `crd_router_sessions.mode` | 现在这条会话实际的模式（设置的那个已经在 `meta.routerMode`） |
  | Thread 里 `router_stopped` 的 `batch`、`attempt`，`session_switched`，内置的 `router.call` | entry 的内容 | 类型跟着包里的形状加，都是可选的 |
  | `workers[].switchRequested` | `crd_workers.switch_requested` | |
  | `workers[].sessions[].endedReason` | `crd_worker_sessions.ended_reason` | 这条会话为什么被换掉 |
  | `workerStates[].failStreak`、`failing` | `crd_workers.fail_streak` 加上当前会话已能读出、还没记账的失败（`inputFailStreak`，和送输入同一个判断），对着 `workerFailureCap` | 连着失败几次、到没到线 |
  | `workerStates[].nextInputSwitch` | `nextInputSwitch(tx, coordinatorId, name)` | 预测此刻 Router 发话或 `@名字` 的结果。`tokens` 只适用于这两种输入，`dead`、`requested`、`cache_expired` 对直聊和交回也生效。无预测时为空 |

  首页概况的 `attention` 里 Router 的那一项，今天是「Router 是 `stopped`」就有，改成 `routerNeedsUser` 是真才有：程序还在自己重试的那几秒不算要用户处理，等额度而要人来管的算。

  原来还写了「`advisor` 的缓存几点过期」，不加：`nextInputSwitch` 是 `cache_expired` 已经说了界面要的那一句，时间本身没有地方显示。

  `packages/http` 的 `MessageOrigin` 加 `coordinator_brief`。`API_VERSION` 从 94 加到 95，一次。提交照 `apps/server/AGENTS.md`：先单独提交 `packages/http` 的类型，再把路由、`schemas.ts`、`api-contract.ts`、`API_VERSION` 和 `pnpm api:contract --record --base HEAD` 追加的指纹一起提交。

  试验台（`apps/e2e/src/coordinator-bench.ts`，今天有 `project`、`defaults`、`new`、`models`、`answer`、`say`、`export`、`watch`、`show`、`worker`、`retry`）加：`switch-router <ID>`、`switch-worker <ID> <名字>`、`mode <ID> <isolated|in-project>`、`end <ID>`、`reopen <ID>`（后两个的接口早就有，试验台今天没包），`new` 加 `--in-project`；`show` 打出上表的字段。另给 stack 加 `agent kill <会话 ID>`（`apps/e2e/scripts/stack.ts`）：按 stack 的 Dispatcher 登记的进程组（`<state_dir>/agent-processes/<pid>.json`，pid 和启动时间都对上）结束一条会话的 Agent 进程，核对的写法照 `apps/server/src/cli/sessions-real.ts` 的 `agent` 场景。验收标准 3 用它，走查的人不手写 `kill`。
- 10b（B6；试验台在 B7）。不加接口，只是全貌和 Thread 的内容多了几样，类型都在 `packages/http/src/coordinators.ts`：

  | 字段 | 出自 | 说明 |
  |---|---|---|
  | `workerStates[].stalled` | `workerDetails` 的 `stalled`（`stallOf`） | `{ line: 'silent' \| 'turn'; since: string }` 或者空。`since` 是那道线的起点，页面写「N 分钟没有输出」用它 |
  | `reminders` | `crd_reminders` 里 `pending` 的，按到点的先后 | 今天是占位的空数组，改成 `{ id, dueAt, text, createdAt }[]`，`id` 是 `R3` 这样的短 ID |
  | Thread 里的 `reminder_due`、`worker_stalled`、`worker_idle`、`quiet` | entry 的内容 | `SystemEvent` 加这四种，形状照「四种系统记录」 |

  - `API_VERSION` 从 96 加到 97，一次。提交照 `apps/server/AGENTS.md`：先单独提交 `packages/http` 的类型，再把 `coordinator-views.ts`、`api-contract.ts`、`API_VERSION` 和 `pnpm api:contract --record --base HEAD` 追加的指纹一起提交。
  - Web 这一边在 B6 里只补到类型检查过：假 Server 的投影（`apps/web/src/storybook/coordinator/project.ts`、`build.ts`）给新字段补默认值，`apps/web/src/lib/coordinator-view.ts` 的 `UNSEEN` 补 `stalled: null`。界面在 B8。
  - 试验台不加命令（提醒是 Router 的工具）。`show` 打出的就是全貌，新字段自然在里面；它另外挑出来打的那几种系统记录（`recentThreadEntries`）加上这四种（B7）。
  - `PROTOCOL_VERSION` 不加，还是 29：没有改 Server 和 Dispatcher 之间的消息，会话包和设备库都不动。
  - Server 的库迁移一次，加「数据变动」里 10b 的表和列，都有默认值或者可以空，不回填。新开一个迁移，不并进 10a 的那一个（`20261210193501_coordinator_recovery`）：写这一段时 dev 的库还没执行过它，但 dev 的 Server 一重启就会执行，往一个可能已经执行过的迁移里加东西，执行过的库就缺列。和 `schema.ts` 的改动同一步、同一个提交（B1），理由同 10a。
- 两步各改一次契约，`API_VERSION` 各加一。没有「继续」的接口。
- **别的版本**（10a）：
  - `PROTOCOL_VERSION` 不加，还是 29。这一批没有改 Server 和 Dispatcher 之间的消息，也没有改设备上让 Server 看得到的行为：S1 加的读取和 `replaying` 都只在 Server 的代理和包的读取里；`in-project` 的启动参数（`builtinTools: 'read_bash'`、`loadSettings`）协议 23 起就有。实施时如果发现非改设备侧不可，按 runtime-layering 的 D26 加版本，并回来改这一条。
  - 设备库（`sessions.sqlite`）不迁移：会话包的表不变。
  - Server 的库迁移一次，加「数据变动」里 10a 的那几列，都有默认值或者可以空；只有 Worker 会话的三个记号按已消费的事件回填（见「数据变动」）。和 `schema.ts` 的改动同一步、同一个提交（S2）：dev 的 Server 启动时就执行迁移，`apps/server/test/sessions-schema.test.ts` 又逐表核对「跑完迁移的库」和「从 `schema.ts` 建的库」一样（K23），分成两个提交的话先交哪一个中间都是坏的。迁移照 `apps/server/AGENTS.md`「迁移」在库的拷贝上生成和演练。

被否决的：

- Claude 暂停解除之后要用户点「继续」（一个 `continueAfterHalt` 命令，对每条会话批准一次）：第五轮的两路 review 在它上面各查出四五处错，补全它要让自动重试、自动换会话、额度到点每一条路都认得「要人批准」。用户定了不管这么宽（D233）。
- 用户点了换会话就立刻开一条新的、只送简报：它会白跑一个回合，Worker 的还会因此叫醒 Router 一次。Router 停着时例外：那时有一个没处理完的 batch 要送。
- 简报和认下的话分成几条输入送：空闲的 claude 连收两条是两个回合，只有简报的那个回合白跑，还会叫醒 Router。
- 没送出去的话从 entry 重拼：entry 存的是原文，Task 的内容、附件的路径是送的时候才拼上的，重拼要把那套规则再走一遍，还可能和当初拼的不一样。
- 换会话的阈值用 context 占用的百分比：窗口是 100 万时没有意义。
- 把 `stalled` 存成一列：它能从会话的数据和阈值算出来；存的只是「提醒到第几次了」。
- 全局静默时让模型定期醒来看一眼：`foundation/12` 定了不用模型轮询。
- 全局静默记了提醒就把次数清掉（等它自然从头算）：那条提醒自己就让「Router 在忙」成立，次数永远到不了二，间隔永远不加倍。
- Router 停下之后一直自动试下去：可能是提示词或者数据让它每次都错，试两次还不行就该让人看。
- Router 自动重试之间加退避：见「风险与待定」。
- 等额度到点之后算一次自动重试：那不是故障，把次数用掉了，后面真出错时就少一次。
- Worker 的会话恢复不了时等 Router 来处理：这件事没有判断的成分，换一条、把话接着送，Router 不用为它多跑一个 turn（纲领第 4 条）。
- 十来个阈值都做成环境变量：见「选项」。
- 在事务里直接调 host 发通知：事务回滚了通知已经发出去；先提交再调，中间崩了就漏。
- （10b）给 Question 加记次数和下一次时间的两列：`crd_notices` 里每次通知已经有一行，次数和时间都在上面；另存一份就多一处要保持一致，还要为升级前的 Question 写一条特例。
- （10b）页面上的 `stalled` 读记账里有没有 `stall_key`：它要等下一轮时钟才清，Worker 已经有输出了页面还标着停滞；而且和「够不着时不下结论」对不上。读取和 `tick` 调同一个纯函数。
- （10b）设备够不着时空闲和全局静默也跳过：那时副本说空闲的 Worker 不会自己动，结论还是对的；跳过的话，设备离线期间到点的提醒叫醒了 Router，别的时钟却停着，规则不一致。真正的空当是「回合结束了事件还没到」，用「回合到齐了没有」补。
- （10b）五种时钟每次 `tick`（1 秒）都跑：见「时钟」的「怎么跑」。
- （10b）实机走查不加入口、按默认阈值等：见「选项」。

### 数据变动

包的表：

| 表 | 主键里其余的列 | 别的列 | 步 |
|---|---|---|---|
| `crd_reminders` | `n` | `due_at`；`text`；`status`（`pending`、`fired`、`cancelled`）；`created_at`、`settled_at`（叫了或者取消的时间）。另加一个 `(coordinator_id, status, due_at)` 的索引：找到点的、列没到点的都走它 | 10b（B1） |

`crd_notices` 是第 9 期（9a）建的，这一期不改它的列，只多写两种情况的行（10a 的那一种 `event` 是 `router_stopped`，只是类型标注多一个取值；10b 的是 Question 的再通知，`event` 还是 `question`，内容多一个可选的 `waitedMs`）。

已有的表加列：

| 表 | 列 | 步 |
|---|---|---|
| `crd_workers` | `switch_requested` | 10a |
| `crd_workers` | `fail_streak`（默认 0，D281） | 10a |
| `crd_worker_sessions` | `ended_reason`：这条会话为什么被换掉，取值和 `nextInputSwitch` 的一样（`dead`、`requested`、`tokens`、`cache_expired`）；归档时结束的是空。界面在 Worker 的会话列表里写它（[web.md](web.md)） | 10a |
| `crd_worker_sessions` | `death_counted`（布尔，默认假）：这条会话「死了」的那一次失败算进 `fail_streak` 了没有（D281） | 10a |
| `crd_worker_sessions` | `turns_seen`（默认 0）：结束事件已经收到的回合；`failed_run`（默认 0）：出错退出已经算进 `fail_streak` 的那次运行（审阅 A1、A3）；`settling_refused`（JSON 数组，默认 `[]`）：记录还在路上时被拒的 `message_worker` 调用，等着第一条要 Router 处理的记录带上（KI-158） | 10a |
| `crd_coordinators` | `router_switch` | 10a |
| `crd_batches` | `auto_retries`（默认 0） | 10a |
| `crd_router_sessions` | `items_cursor`、`last_turn`（`in-project` 用，见 [coordinator-interactions.md](coordinator-interactions.md)「`in-project` 的 Router」；都可以空） | 10a（S7 用，列在 S2 一起加） |
| `crd_workers` | `stall_key`（文本）、`stall_count`（默认 0）、`stall_next_at`；`idle_reminded_for`（提醒过的那一段空闲的起点）。除了 `stall_count` 都可以空 | 10b（B1） |
| `crd_coordinators` | `quiet_count`（默认 0）、`quiet_next_at`、`quiet_entry`（整数，一条 entry 的 `seq` 或者 0）；`reopened_at`。除了 `quiet_count` 都可以空 | 10b（B1） |

这些列在同一个迁移里加（`20261210193501_coordinator_recovery`；审阅后加的两列原来是另一个迁移，两个都没发布过，dev 库也没执行过，复审时合成一个，`fail_streak` 和三个记号一起出现，就不会有「已经计过、记号还没有」的库）。迁移时按已经消费的事件回填 Worker 会话的三个记号：`turns_seen` 取已消费的 `turn_ended` 里最大的回合号，结束事件还在设备上或者还没交出的回合不算（复审 R1：那个回复还会进 Thread，这之前不换）；第 5 期之前的旧会话（`as_replica_sync.origin` 是 `legacy`）这里没有事件，取副本的 `turn_count`。已消费的 `start_failed`、不能再试的 `recovery_failed` 把 `death_counted` 标上，已消费的出错退出把 `failed_run` 填成它的运行：升级之前处理过的失败不再计，`fail_streak` 从 0 开始；也免得设备丢库时丢了最后一个回合事件的会话一直算没到齐。KI-158 的 `settling_refused` 也并进这个迁移（2026-12-11，那时 dev 库和 live 都还没执行它），不回填：之前的版本被拒的调用没有记下，之前的代码暂收（`input_id` 是空）的那几句不再带过去，简报里照样标没送到。

10b 比原来少的（2026-12-11）：`crd_questions` 不加 `notify_next_at`、`notify_count`（从 `crd_notices` 推，见「时钟」的 Question）；`crd_coordinators` 不加 `quiet_since`（没有人读）。10b 的表和列由 B1 一次加进 `schema.ts`，同一个提交里带上 Server 的迁移（新开一个，不回填）；`store.ts` 里对应的写函数也在 B1 加，后面几步只调。

10a 的列今天都没有。`switch_requested`、`router_switch` 是布尔（默认假）；`ended_reason` 可以空。它们由 S2 一次加进 `schema.ts`，同一步、**同一个提交**里带上 Server 的迁移（一次）；`store.ts` 里对应的写函数也在 S2 加，后面几步只调。

`router_reason` 的 JSON 里多一个 `final`（10a；`types.ts` 的 `RouterReason`），`manualReason` 的取值是三种（已有）。`crd_entries.input_session`、`input_id`（字符串，已有）允许几条 entry 指着同一条输入（没有唯一约束）。`system.event` 的内容多一种 `session_switched`，`router_stopped` 的内容多 `batch`、`attempt`，`FailReason` 多一种 `turn_timeout`（都在 `types.ts`）。10b 再多四种 `system.event`（`reminder_due`、`worker_stalled`、`worker_idle`、`quiet`，形状在「时钟」的「四种系统记录」），`QuestionNoticePayload` 多一个可选的 `waitedMs`。

**内置工具调用的内容形状**（`in-project` 的 Router 用，S2 就定，四步共用：S2 的简报和 `entryLine`、S7 的 `syncRouterItems`、S8a 的 `packages/http`、S9 的界面）。`router.call` 的内容今天只有一种（`types.ts` 的 `RouterCallContent`：`tool`、`args`，加 `result`、`returned`、`rejection` 之一）。加第二种：

```ts
{ tool: string; builtin: true; args: Record<string, string>; at: string; item: number }
```

- `tool` 是原生的工具名（`Read`、`Grep`、`Bash` 等）；`args` 只有关键的参数（读文件的路径、搜索的模式和路径、命令的文字），每个值按 host 的截断上限截；`at` 是发生的时间（那条 item 的时间，entry 自己的 `at` 是记下的时间）；`item` 是那条 item 的编号。是哪条会话、第几个回合在 entry 自己的 `session_id`、`turn` 上，不重复放进内容。
- 没有 `result`、`returned`、`rejection`：`composer/attempt.ts` 的 `doneCalls` 只收 `result` 是字符串的，内置的自然不进「已经做了的调用」；`composer/batch.ts` 的 `entryLine` 对 `args` 做的是 `JSON.stringify`，两种都能用。
- 认它只看 `builtin` 是真。`packages/http`：`coordinators.ts` 加「接口和试验台」里的字段和两个接口，`sessions.ts` 的 `MessageOrigin` 加一种。

会话包的表和设备库不变。

### 逻辑变动

标着 S 几的是 10a 的哪一步做（见「实施步骤」）。标着「新」的文件今天不存在。

**`packages/sessions`**（10a，S1；别的不动）

| 文件 | 内容 |
|---|---|
| `src/sessions.ts` | `SessionsApi` 加 `inputText(sessionId, inputId, tx?)`：一条输入当初交出去的原文，没有就是空。包自己的实现按输入 ID 读 item |
| `src/remote/proxy.ts` | 代理的 `inputText`：先读副本里的 item，没有再读还留着的 `send` 命令；`get().replaying` 在设备连着、这次连接还没说 `sessions.synced` 时为真 |

**`packages/coordinator`**。对 `crd_` 表的写都经 `src/store.ts` 那几个写函数，这一期新加的列和表也一样，不在各个文件里直接写表。

| 文件 | 内容 | 步 |
|---|---|---|
| `src/host.ts`、`src/context.ts` | 上面那张选项表和校验 | S2、B1 |
| `src/schema.ts`、`src/store.ts`、`src/types.ts` | 上面的表和列、它们的写函数；`RouterReason.final`；`session_switched`；`turn_timeout`；内置工具调用的内容形状。10b：`crd_reminders` 和几列、四种系统记录的内容、`waitedMs` | S2、B1 |
| `src/board.ts`、`src/components/status.ts` | `boardStatus`、`statusView` 加不带最近 entry 的选项 | S2 |
| `src/composer/brief.ts`（新） | 三种简报和压的先后 | S2 |
| `src/workers/switch.ts`（新） | Worker 换的那个函数；认下旧会话上没送出去的话 | S3 |
| `src/workers/sessions.ts`、`registry.ts` | `sendToWorker` 改收 `ctx` 和这一次调用的 `seq`，里面加：查换不换；`nextInputSwitch` | S3 |
| `src/host.ts`、`src/composer/batch.ts` | `CoordinatorsError` 的 `refusal` 加两种；`entryText` 为 `session_switched` 加一支 | S3 |
| `src/workers/events.ts` | `retryable` 是假的 `recovery_failed` 走换，不再记那条要 Router 处理的 entry | S3 |
| `src/workers/events.ts`、`sessions.ts`、`state.ts` | `fail_streak` 的加一和清零、`death_counted`；到线之后 `sendToWorker` 拒绝 Router 的话；到线时 entry 多一句、不自动换；`returnsOnMessage` 对死会话是真、到线是假（D281） | S4 |
| `src/control/router.ts`、`router-harness.ts`，`test/support/scripted-router.ts` | 接口加 `retire`、`overdue`；`replace` 在没有现在的会话时的做法。两个实现都做 | S5 |
| `src/control/delivery.ts`、`src/commands.ts` | 删掉 `retriesByItself`；自动重试的计数和 `final`（用完两次的在 `failed` 里当场标）；`router_stopped` 的内容带 `batch`、`attempt`；人的动作（含 reopen）清掉计数 | S5 |
| `src/control/router-clock.ts`（新）、`src/control/kick.ts` | 回合超时、自动重试、额度到点；`tick` 里对每个 `open` 的 Coordinator 调它，各自的事务 | S5 |
| `src/attention.ts`（新）、`src/store.ts` | `routerNeedsUser`；它变成真的几处调 `recordNotice`（带 `.onConflictDoNothing()`） | S5 |
| `src/control/router.ts`、`router-harness.ts`，`test/support/scripted-router.ts` | `describe()` 加 `usedTokens`、`idle`、`inTurn`；`replace` 的新会话用哪种模式 | S6 |
| `src/control/delivery.ts` | `pump` 和 `retry()` 里决定换不换 Router 的会话 | S6 |
| `src/composer/attempt.ts` | `replace` 时前面那一份 Status 换成 Router 的简报 | S6 |
| `src/composer/launch.ts`、`src/control/router-harness.ts`、`delivery.ts` | `in-project`：启动参数、`syncRouterItems` 和三个时机、归属只填一次、自己开的回合进行时不送 batch（[coordinator-interactions.md](coordinator-interactions.md)）；`index.ts` 的 `close()` 退订 `onChange` | S7 |
| `src/commands.ts`、`src/reads.ts`、`src/index.ts` | `switchWorkerSession`（S3）、`switchRouterSession`（S6）、`setRouterMode` 和 `create` 收 `in-project`（S7）；读取里新加的 | S3、S6、S7 |
| `src/clocks/index.ts`（新）、`src/control/kick.ts`、`src/context.ts`、`src/commands.ts`、`test/boundaries.test.ts` | `runClocks` 和 `clockEveryMs` 的那道门（上一轮的时间挂在 `ctx` 上），`tick` 调它；五种时钟各一个空函数；reopen 记 `reopened_at`、清全局静默的三列；`src/clocks/` 划进控制层 | B1 |
| `src/workers/sessions.ts`、`src/reads.ts`、`src/index.ts`、`src/board.ts` | 「回合到齐了没有」提成一个函数，`uncounted`、`switchForInput` 改成调它；`workerDetails` 加 `replyInFlight`；`readWorkers`、`readWorker` 的参数（`Pick<Ctx, 'host' \| 'limits'>` 和可选的 `now`），调它们的四处跟着改 | B1 |
| `test/support/world.ts`、`src/store.ts` | `seam` 和 `scripted` 的选项透传 10b 的七个；`insertWorker` 给 10b 的几列默认值 | B1 |
| `src/clocks/reminders.ts`（新）、`src/components/reminders.ts`（新）、`src/tools/router-tools.ts`、`src/board.ts` | 提醒的数据和规则；`set_reminder`、`cancel_reminder`；`list` 加 `reminders`，`read` 认 `R`，`read_status` 加提醒；到点合成一条 | B2 |
| `src/workers/stall.ts`（新）、`src/reads.ts`、`src/board.ts` | `stallOf`（纯函数）和 `workerStall`（读会话再调它）；`workerDetails` 加 `stalled`；Router 的 `list workers`、`read <名字>` 带 `stalled` | B3 |
| `packages/sessions` 的测试 | 补一条守着「每次加 `turnCount` 都交出一条 `turn_ended`」（`replyInFlight` 靠它，见「风险与待定」） | B3 |
| `src/clocks/stall.ts`、`idle.ts`（新） | 停滞和空闲的记账、两种 entry | B3 |
| `src/clocks/questions.ts`、`quiet.ts`（新） | Question 的再通知；`ballOf`、`ballSomewhere` 和全局静默 | B4 |
| `src/composer/batch.ts` | `entryText` 为四种系统记录各加一支 | B2、B3、B4 各加自己的 |
| `src/index.ts`、`src/reads.ts` | 给 host 的读取：还没到点的提醒（`reminders(id)`） | B2 |

**`packages/prompts`**（都在 `src/coordinator/`）：

- `brief.ts`（新；三种简报的文字，S2）。
- `worker.ts` 的 `workerEventText` 和 `refusals.ts` 里说死会话的那几句；`session_switched` 给 Router 看的文字；只有简报时的那句「接着做」（S3）。
- `refusals.ts` 的 `worker_failing` 和到线时 entry 后面那一句（D281，S4）。
- `router.ts` 的 `in-project` 那一段、`batch.ts` 里 `in-project` 重送时的那一句（S7）。
- 10b：`clocks.ts`（新；四种系统记录给 Router 看的文字，B2、B3、B4 各写自己的那一种）；`tools.ts` 的 `ROUTER_TOOL_TEXT` 加两个工具的说明、`RouterToolRejection` 加取消提醒的三种拒绝，`work-tools.ts` 的 `readToolText` 里 Router 的 `list`、`read`、`read_status` 说明加提醒，`board.ts` 的提醒那一段和 `list reminders` 的文字（不加进 `boardGroups`）（B2）；`board.ts` 里 `list workers`、`read <名字>` 的 `stalled`（B3）；`router.ts` 的系统提示词里被提醒时怎么做、`set_reminder` 什么时候用（B5）。

**`apps/server`**：迁移（S2）；`src/domain/coordinators.ts`（`create` 传 `routerMode`，新命令的转接；`coordinatorCommand` 按 `refusal` 分错误码）、`src/domain/coordinator-views.ts`（全貌的新字段、`attention`）、`src/http/app.ts`、`schemas.ts`、`api-contract.ts` 和指纹（S8a）。10b：迁移（B1）；`coordinator-views.ts` 的 `stalled`、`reminders`，`api-contract.ts` 和指纹，`src/config.ts` 的 `VIBENCH_COORDINATOR_LIMITS`（解析成 `coordinatorLimits`）、`src/runtime.ts` 把它交给 `CoordinatorService`、`domain/coordinators.ts` 传给包（B6）。

**`apps/e2e`**：试验台的几个命令和 `stack agent kill`（S8b）。10b：`stack up --coordinator-limits`、`show` 多挑四种系统记录（B7）。

**`apps/web`**：[web.md](web.md)「10a 这一批的界面」（S9）；假 Server 的投影跟着类型补默认值（S8a）。10b：「时钟」的「界面」（B8）；假 Server 的投影补默认值、`lib/coordinator-view.ts` 的 `UNSEEN` 补 `stalled: null`（B6）。

**文档**，谁改了它说的东西谁在同一个提交里改，不攒到最后：

- `kb/docs/agent-messages.md`：三种简报和 `coordinator_brief`（S2）、说死会话的几句和 `session_switched`（S3）、到线的几句（S4）、`in-project` 的那一段（S7）；10b：两个工具的说明和提醒到点的那一条（B2）、停滞和空闲的两条（B3）、全局静默的那一条（B4）、系统提示词里加的那一段（B5）。
- `kb/docs/glossary.md`：`turn_timeout` 和 `final`（S5）、`session_switched`（S3）、Router 的模式在界面上的两个叫法（S9）；10b：提醒的短 ID `R`（B2）、`stalled` 和两道线的叫法（B3）、四种系统记录在界面上的说法（B8）。
- `kb/docs/server-api.md`（S8a；10b 是 B6）；`kb/docs/stack.md` 的试验台命令和 `kb/docs/verification-steps.md` 的走查（S8b；10b 是 B7）。
- `kb/docs/coordinator/foundation/12-sessions-clock-faults.md`「全局静默」：球在某处的条件里补一句「Worker 的回复还在路上」（B4；机制改了先改 foundation）。
- `packages/coordinator/AGENTS.md`、`packages/sessions/AGENTS.md` 的接口表，各步改到的各自改。

### 实施步骤

每步先写测试，时间都用假的；新写的测试要见过它失败一次。10a 做完、验完、合入之后再做 10b。

**10a**（2026-12-11 重切，连同 Router 的模式和界面；审阅后 S8 拆成两步）

一步是一个 agent 的一次会话。类型照分工：核心后端和前端一种，简单后端一种，验证单独一个。每步收尾在根目录跑一次 `pnpm test --changed` 和 `pnpm typecheck`；改到的模块的 `AGENTS.md` 和「逻辑变动」里归这一步的 `kb/docs/` 文档同一个提交里改。

```
S1 ──────┐
S2 ─┬────┴─ S3 ── S4 ────┐
    └─ S5 ── S6 ── S7 ───┴─ S8a ─┬─ S8b ─┬─ S10
                                 └─ S9 ──┘
```

- S1 和 S2 可以并行（不同的包）。S3 要 S1 和 S2 都做完。
- S3→S4（Worker 这一边）和 S5→S6→S7（Router 这一边）可以并行。两边各改各的文件，下面几个是共用的，各加各的几行、不动对方的函数，提交时只带自己的改动：`packages/coordinator/src/` 的 `commands.ts`、`reads.ts`、`index.ts`、`composer/batch.ts`，`packages/prompts/src/index.ts`，`packages/coordinator/AGENTS.md`，`kb/docs/agent-messages.md`、`glossary.md`。
- S8a 要 S4 和 S7 都做完。S8b 和 S9 都只要 S8a，可以并行。S10 要 S8b 和 S9。

步骤：

- [x] **S1 会话包：按输入 ID 读原文、`replaying`**（核心后端；没有依赖）
  - 做：「逻辑变动」里 `packages/sessions` 的两行。只加读取，写路径、协议、设备库都不动。
  - 测试（在 `packages/sessions`）：`inputText` 四种各一条（已经交出去的输入；排着的；还只是 Server 上一条命令的；设备没有记录时清单里的命令）；包和代理的对照测试（同一串操作，两边读到的原文一样）；`replaying` 在「连上还没对完账」「对完账」「断线」三种时的值。
- [x] **S2 数据、选项、简报**（核心后端；没有依赖）
  - 做：
    - `schema.ts` 加 10a 的全部列（含 `in-project` 用的两列和 `death_counted`），`store.ts` 的写函数。Server 的迁移和它们**同一个提交**（在库的拷贝上生成和演练，照 `apps/server/AGENTS.md`「迁移」）。
    - `types.ts`：`RouterReason.final`、`session_switched`、`turn_timeout`、内置工具调用的内容形状（「数据变动」）。
    - 选项和校验。
    - `composer/brief.ts` 和 `@vibench/prompts` 的 `brief.ts`；`boardStatus` 不带最近 entry 的选项。这一步简报只是拼得出来，还没有人调它。
  - 测试：三种简报各用固定的数据做逐字快照（`test/messages/`），数据里有几条连着的内置工具调用（直接往库里插）；压的先后每一步各一条；不动的几样不动；用户的话原样（property test，固定种子，并进 `packages/prompts/test/verbatim.property.test.ts`）；选项的校验；`test/schema.test.ts`；Server 的 `test/sessions-schema.test.ts` 和旧库升级之后新列是默认值。
  - 对应验收标准 9。
- [x] **S3 换 Worker 的会话**（核心后端；依赖 S1、S2）
  - 做：`workers/switch.ts`；`sendToWorker` 改收 `ctx`，里面的条件和「空着」；`nextInputSwitch`；`retryable` 是假的 `recovery_failed` 自动换；给死会话再发话时换；`switchWorkerSession` 和两种 `refusal`；`ended_reason`；`session_switched` 的记录和 `entryText` 的那一支；说死会话的那几句文字。
  - 测试：用 `test/support/world.ts` 的 `seam(options, new ScriptedRouter())`（Router 按脚本回答，Worker 的会话是真的会话包加 `FakeRunner`，和今天的 `worker-events.test.ts` 一样）。验收标准 1（直通的那一句除外）和 4 的每一句各一条；「途中重启」是 `seam()` 自己的重启（关掉旧的包和连接、同一个库文件上重新造），提交之前和之后各一次；`nextInputSwitch` 每种取值各一条，读到的和送输入时实际做的一致；结果不明的、会话包自己写的、`coordinator_first_input` 和 `coordinator_brief` 的不原样带；简报里没有这一次正在送的那句话。
- [x] **S4 Worker 连着失败（D281）**（简单后端；依赖 S3）
  - 做：「Worker 连着失败」一节，除了「人的动作清零」（直通那一批）。
  - 测试（同 S3 的环境）：三种失败各加一、混着算；只有 `completed` 的回合清零，出错、被打断、撞额度的回合不清也不加；不算的六种不加（被打断的那一种在测试里直接调会话包的 `interrupt` 造）；使用者停掉的会话原生原因是 `failed` 的不加；到线时 entry 多一句；到线的那一次是回不来时没有换会话；到线后 Router 的话被拒绝、没有拉它回来、没有换会话、返回写明下一步；**副本先死、事件后到**：失败两次之后让会话死掉、事件扣着不交，这时 Router 发话被拒绝而且次数是 3，事件放行之后次数还是 3；全貌里读得出 `failStreak` 和 `failing`。文字做快照。
  - 对应验收标准 3 的连着失败那一句。
- [x] **S5 Router 的自动处理**（核心后端；依赖 S2）
  - 做：「Router 的故障」「Router 的额度」「通知」里 10a 的全部，和 `tick` 里的那一行。这一步 `replace` 前面还是今天的那一份 Status。
  - 测试（`seam()`）：验收标准 5、6、7，和 8 里自动重试、额度到点的那两种；第二次自动重试失败的那个事务里就有 `final`、通知和收掉，不用再调 `tick`；回合超时还有次数时 Thread 上有一条 `router_stopped`（`turn_timeout`）、Router 是处理中；reopen 重送时次数归零；`recordNotice` 同一件事写两次只有一行、不抛错；`test/both.test.ts` 两个实现得出一样的结果；今天 `retry.test.ts`、`kick.test.ts` 里「会话丢了自动重试一次、再丢就停」的用例改成存下来的两次；7 的撞额度用录下的样本（`apps/server/test/fixtures/usage-limit-hit.json`）和固定的时间造。
  - property test（固定种子）：任意一串 Router 的失败和成功、人的重试，两次人的动作之间自动重试不超过两次，`final` 之后没有任何自动的动作，一个 batch 做完之后下一个 batch 的次数从零开始；任意一串时间的跳跃，每个 Coordinator 每次 `tick` 最多动一次。
- [x] **S6 换 Router 的会话**（核心后端；依赖 S5）
  - 做：`describe()` 加的三样；`pump` 和 `retry()` 看 token 和 `router_switch`；`switchRouterSession` 在每种状态下做什么、返回哪一种；程序自己换时模式读 `lastRouterSession`；`attemptText` 的简报；`session_switched` 的记录。
  - 测试（`seam()`）：验收标准 2（换模式的那一句在 S7 补），8 里换会话的那一种；`switchRouterSession` 每种状态各一条，含「程序已经放弃、旧会话已经收掉」时点它是当场换、不是 `none`；人的动作清掉 `final` 和次数之后程序又试了两次；Router 的会话不空着时不换、要求留着。
- [x] **S7 Router 的模式**（核心后端；依赖 S6）
  - 做：[coordinator-interactions.md](coordinator-interactions.md)「改名和换模式」里的 `setRouterMode` 和「`in-project` 的 Router」一节；`create` 收 `in-project`；系统提示词里 `in-project` 的那一段。
  - 测试：那份 spec 实施步骤里「一条 Router 会话的模式是怎么定的三种情况」和「`in-project`」两条列的每一样；一个回合里超过一页（100 条）的内置调用都记上了；`close()` 之后 `onChange` 不再触发读取；验收标准 2 的换模式那一句；记着 `router_switch` 时不等自己开的回合；提示词快照。内置工具的名字拿一段录下的原生消息核对。
- [x] **S8a Server 和接口**（简单后端；依赖 S4、S7）
  - 做：「接口和试验台」里 10a 的类型、路由、全貌、`attention`、错误码的映射、`API_VERSION` 95 和指纹（`packages/http` 的类型先单独提交）；Web 的假 Server 投影（`apps/web/src/storybook/coordinator/project.ts`、`build.ts`）给新字段补默认值，让类型检查过，界面不动；`kb/docs/server-api.md`。
  - 测试：Server 的接口测试，每个新接口和每种拒绝各一条（Worker 不存在是 404 而且说的是 Worker；不是 `advisor` 是 `coordinator_switch_refused`，不是 `coordinator_retry_refused`）；全貌的每个新字段；`attention` 在「还在自动重试」「`final`」「等额度要人来管」三种时的值；`apps/web/test/coordinator-fake-contract.test.ts`。
- [x] **S8b 试验台和走查文档**（简单后端；依赖 S8a；可以和 S9 并行）
  - 做：试验台的 `switch-router`、`switch-worker`、`mode`、`end`、`reopen`、`new --in-project`，`show` 打出新字段；`stack agent kill`；`kb/docs/stack.md`；把「实机走查」的 W1 到 W7 写进 `kb/docs/verification-steps.md`「Coordinator 的会话」，C2c 里「自动重试之后再丢一次就停下」改成两次。
  - 测试：`apps/e2e` 现有的测试；`stack agent kill` 对一个没登记的 pid、启动时间对不上的 pid 都拒绝（不发信号）。
- [x] **S9 界面**（前端；依赖 S8a）
  - 做：[web.md](web.md)「10a 这一批的界面」。
  - 测试：见那一节末尾。
- [x] **S10 实机走查**（验证；依赖 S8b、S9）
  - 做：验收标准 10、11，[coordinator-interactions.md](coordinator-interactions.md) 验收标准 6，照「测试与验证」里实机的那一段。

审阅照总 plan「每期怎么做」。

**10b**

2026-12-11 重切成 B1 到 B9（连同最小一套界面）。一步是一个 agent 的一次会话；类别照分工：核心后端和前端一种，简单后端一种，验证单独一个。每步先写测试、时间都用假的，新写的测试要见过它失败一次；收尾在根目录跑一次 `pnpm test --changed` 和 `pnpm typecheck`；改到的模块的 `AGENTS.md` 和「逻辑变动」里归这一步的 `kb/docs/` 文档同一个提交里改。

```
B1 ─┬─ B2 ─┐
    ├─ B3 ─┼─ B5 ──────────────┐
    └─ B4 ─┤                   ├─ B9
           └─ B6 ─┬─ B7 ───────┤
                  └─ B8 ───────┘
```

- B2、B3、B4 都只要 B1，可以并行。各写各的文件，下面几个是共用的，各加各的几行、不动别人的函数，提交时只带自己的改动：`packages/coordinator/src/composer/batch.ts`（`entryText` 的一支）、`packages/prompts/src/coordinator/clocks.ts` 和 `src/index.ts`、`packages/coordinator/AGENTS.md`、`kb/docs/agent-messages.md`、`glossary.md`。B2 和 B3 另外都改这三个（一个加提醒，一个加 `stalled`）：`packages/coordinator/src/board.ts`、`src/reads.ts`、`packages/prompts/src/coordinator/board.ts`。`workers/sessions.ts` 在 B1 之后这三步都不改；B4 不碰 `workers/`。
- B5 和 B6 都要 B2、B3、B4 做完，互相不依赖，可以并行（B5 在包和提示词里，B6 在 Server 和 `packages/http`）。
- B7、B8 都只要 B6，可以并行。B9 要 B5、B7、B8。
- 四种系统记录的内容、表和列、选项都在 B1 定，后面几步不改形状；要改的回来改这份 spec。

步骤：

- [x] **B1 数据、选项、入口**（核心后端；没有依赖）
  - 做：
    - `schema.ts` 加 `crd_reminders` 和 10b 的几列（「数据变动」），`store.ts` 的写函数。Server 的迁移和它们**同一个提交**，新开一个（在库的拷贝上生成和演练，照 `apps/server/AGENTS.md`「迁移」）。
    - `types.ts`：四种系统记录的内容、`QuestionNoticePayload.waitedMs`。
    - 选项和校验（`stallSilentMs`、`stallTurnMs`、`idleRemindMs`、`questionRemindMs`、`quietMs`、`backoffCapMs`、`clockEveryMs`）。
    - `clocks/index.ts` 的 `runClocks`：`clockEveryMs` 的那道门（上一轮的时间挂在 `ctx` 上，不放模块级的变量）；对每个 `open` 的 Coordinator、每种时钟各一个事务；五种先是空函数。`tick` 调它。`test/boundaries.test.ts` 把 `src/clocks/` 划进控制层（`LAYERS` 和 `behindTheSeam` 都加）。
    - reopen 记 `reopened_at`、清全局静默的三列。
    - 时钟读会话事实的路（「怎么跑」和「读设备副本的地方用哪个判断」）：`workers/sessions.ts` 里把「回合到齐了没有」提成一个函数，`uncounted`、`switchForInput` 改成调它（行为不变）；`workerDetails` 加 `replyInFlight`；`readWorkers`、`readWorker` 的参数改成 `Pick<Ctx, 'host' | 'limits'>` 加可选的 `now`，`index.ts`、`board.ts` 的四处跟着改。
    - 跟着要动的几处：`test/support/world.ts` 的 `WorldOptions`（`seam` 和 `scripted` 都透传 10b 的七个选项）；`store.ts` 的 `insertWorker` 给新列默认值；`packages/coordinator/test/schema.test.ts` 的 `KEYS` 和 `apps/server/test/sessions-schema.test.ts` 的表名清单加 `crd_reminders`。
  - 测试：`test/schema.test.ts`；Server 的 `test/sessions-schema.test.ts` 和旧库升级之后新列是默认值；`replyInFlight` 用 `seam` 加 `hold` / `release`：回合在副本上结束、事件扣着时是真，交到之后是假，会话是死的、Worker 归档了都是假；同一个进程里两个包实例的那道门各记各的；选项的校验（`test/options.test.ts`）；门：`clockEveryMs` 是 5 秒时一秒调一次 `tick`，一轮只跑一次，是 0 时每次都跑，包重新造出来的第一次一定跑；一个 Coordinator 的一种时钟抛错，别的 Coordinator 和别的几种照跑（往空函数里注入）；`ended` 的不跑；reopen 之后 `reopened_at` 有值。
  - 完成标准：这一步之后行为没有变化（五种都是空的，包里现有的测试不改断言都过）；B2、B3、B4 要的表、列、写函数、类型、选项、`readWorkers` 的参数和 `replyInFlight` 都在了，三步各自开工时不用再碰 `workers/sessions.ts`、`schema.ts`、`context.ts`。
- [x] **B2 提醒**（简单后端；依赖 B1）
  - 做：「时钟」的「提醒」一节：两个工具和校验、`list`、`read`、`read_status`；到点合成一条 `reminder_due` 和给 Router 看的文字；给 host 的读取 `reminders(id)`；工具的说明和三种拒绝的文字。
  - 测试（`scripted()`，Router 按脚本调工具）：验收标准 17 的每一句各一条（「重启」是 `reopen()` 换一个新的包实例；「简报的 Status 里有」用 `routerBrief` 直接验）；`after_minutes` 和 `text` 的边界各一条；取消的三种拒绝；Worker 的工具表里没有这两个，有没到点的提醒时它的 `list`、`read_status` 里没有提醒、它 `read R1` 被拒绝；一个提醒都没有时 Router 的 `read_status` 和简报的现有快照不变；`R` 写进 `record_decision` 的 `links` 被拒绝；工具的说明和几段文字做快照（`test/messages/`，`router-tools.json` 会变）。
  - 对应验收标准 17。
- [x] **B3 停滞和空闲**（核心后端；依赖 B1）
  - 做：「时钟」的「停滞」「空闲」两节：`workers/stall.ts` 的 `stallOf` 和 `workerStall`；`workerDetails` 的 `stalled`，Router 的 `list workers`、`read <名字>` 带上（`packages/prompts/src/coordinator/board.ts`）；`clocks/stall.ts`、`clocks/idle.ts`；两种 entry 和给 Router 看的文字。空闲读 B1 的 `replyInFlight`，这一步不改 `workers/sessions.ts`。
  - 测试：
    - `stallOf` 是纯函数，直接喂事实：三种结果的先后；两道线各测差一点、正好、过了三处；四个时间各自最晚时起点取它；记号在「有了输出」「换了回合」时变、总时长的那种有输出不变。
    - 下一次的时间：第一次是两倍的阈值；`backoffCapMs` 配得比两倍的阈值小时第一次也封顶。
    - `packages/sessions` 的测试里补一条：每次加 `turnCount` 都交出一条 `turn_ended`（守着 `replyInFlight` 的前提；这一条本来就成立，先临时去掉那一处的事件见它失败一次）。
    - 收尾跑一次整个包的测试（`packages/coordinator` 里 `pnpm test`）：`worker-events`、`worker-failures`、`worker-switch`、`in-project`、`router-clock` 几个文件里有把时间往前推 31 到 61 分钟再 `tick` 的用例，现在会多出空闲、停滞的 entry 和 Router 的回合。和那条用例要验的事无关的，给它的环境传大的阈值，不改它断言的意思；不在 `world.ts` 里把默认值调大。
    - `seam(options, new ScriptedRouter())`（Worker 的会话是真的会话包加 `FakeRunner`）：验收标准 12、13、16 的每一句各一条。够不着用假设备的离线和暂停（`test/support/world.ts` 的 `runner.device(…)`）各造一遍；「事件还扣着」用 `hold` / `release`。
    - 读全貌的 `stalled` 和 `tick` 记的 entry 对得上（同一个时刻读）。
    - property test（固定种子）：任意一串「时间往前走、Worker 有输出、换回合、停下、设备离线又回来」：记下的每一条停滞提醒都对应一段确实过了线的时间；同一段里相邻两条的间隔是加倍的、不超过上限；`tick` 调得多密，提醒的条数都一样。
  - 对应验收标准 12、13、16。
- [x] **B4 Question 的再通知和全局静默**（核心后端；依赖 B1）
  - 做：「时钟」的「Question」「全局静默」两节：`clocks/questions.ts`；`clocks/quiet.ts` 的 `ballOf`、`ballSomewhere` 和记账；`quiet` 的 entry 和给 Router 看的文字；`foundation/12` 补一句「回复还在路上」。提醒那一条直接读 `crd_reminders`（B1 的写函数造数据），不等 B2；「回复还在路上」读 B1 的 `replyInFlight`。这一步只在 `src/clocks/` 里读会话事实的结果，不碰 `workers/`、不出现 `host.sessions`（`boundaries.test.ts` 会拦）。
  - 测试：
    - Question（`scripted()`）：验收标准 14 的每一句各一条；下一次的时间对着手算的值（n 是 1、2、3，和封顶）；reopen 之后不早于一个时限；`crd_notices` 里一行都没有的组不抛错；组里第一题取消了、第二题还 `open`：再通知的那一行的 `ref` 还是第一题的短 ID，`occurrence` 是 2。
    - 全局静默（`seam(options, new ScriptedRouter())`）：验收标准 15 的每一句各一条；「球在某处」的八条各造一次只有它成立；起色的两种（有人接着球、水位之后有别的 entry）；Router 被叫醒的那个回合自己不算起色。
    - 第一段安静里的整个回合（审阅 B2 的那段经过，`clockEveryMs` 传 0）：开始安静之后、到点前四秒用户说一句，Router 三秒答完又空下来；把 `tick` 的间隔设成 1 秒和 1 分钟各重放一遍：原来到点的那一刻都没有叫，各只在 Router 答完之后满一个 `quietMs` 时叫了一次（从时钟第一次看到又安静下来的那一轮算，两种间隔下这个时刻差不到一个 `tick`）。
    - property test（固定种子）：任意的事实（Worker 的 state 和 `replyInFlight`、Question、提醒、Router 的状态、`pendingForRouter` 的两个结果）：`ballOf` 的结果和照那张表逐条算出来的一致。对着纯函数写，不起环境。
    - 收尾跑一次整个包的测试，同 B3 的那一条：现有的把时间推得很远的用例里，有没做完的 Task 而没人在工作的会多出 `quiet`。
  - 对应验收标准 14、15。
- [x] **B5 提示词和收口**（核心后端；依赖 B2、B3、B4）
  - 做：Router 的系统提示词里加的那一段（被提醒停滞、空闲、没人在工作时各怎么做；`set_reminder` 什么时候用；这一批不提打断）；跨几种时钟的测试。
  - 测试：提示词快照（`router-system-prompt.txt`、`router-system-prompt-in-project.txt`）；验收标准 18（Server 停三小时是把假时间往前拨三小时再 `tick`，end 两天是 end、拨两天、reopen）；把 `tick` 的间隔换成 1 秒、7 秒、1 分钟重放同一段经过，五种各自记的条数一样；property test（固定种子）：任意一串时间的跳跃（含很大的），每个对象每轮最多记一条，下一次的时间不早于这一次加一个阈值。
  - 对应验收标准 18，和 19 的文字（真机上看在 B9）。
- [x] **B6 Server 和接口**（简单后端；依赖 B2、B3、B4）
  - 做：「接口和试验台」里 10b 的类型、全貌的两样、`API_VERSION` 97 和指纹（`packages/http` 的类型先单独提交）；`VIBENCH_COORDINATOR_LIMITS`（`config.ts` 解析成 `coordinatorLimits`，`runtime.ts` 交给 `CoordinatorService`，`domain/coordinators.ts` 传给包；只认「选项」表里的十四个键）；Web 这一边只补到类型检查过（假 Server 的投影给新字段补默认值，`lib/coordinator-view.ts` 的 `UNSEEN` 补 `stalled: null`），界面不动；`kb/docs/server-api.md`。
  - 测试：Server 的接口测试（照 `apps/server/test/coordinator-recovery-api.test.ts` 的造法，时间用测试 Server 的 `clock.advance` 推）：全貌里 `reminders` 和 `stalled` 各一条；Thread 里读得出四种系统记录；环境变量的三种错（不认识的键、不是数、校验不过）启动时报错、写明是哪一个，不设时是默认值；`apps/web/test/coordinator-fake-contract.test.ts`。
- [x] **B7 试验台和走查文档**（简单后端；依赖 B6；可以和 B8 并行）
  - 做：`stack up --coordinator-limits`（照 `--idle-timeout` 存在 `Stack` 上，`stack server kill`、`stack server start` 之后还带着）；试验台 `show` 的 `recentThreadEntries` 多挑四种系统记录；`kb/docs/stack.md`；把「实机走查（10b）」的 X1 到 X5 写进 `kb/docs/verification-steps.md`「Coordinator 的会话」。
  - 测试：`apps/e2e` 现有的测试；`--coordinator-limits` 给的不是 JSON 时 `stack up` 当场报错，不起 Server。
- [x] **B8 界面**（前端；依赖 B6）
  - 做：「时钟」的「界面」一节。
  - 测试：见那一节末尾。
- [x] **B9 实机走查**（验证；依赖 B5、B7、B8）
  - 做：验收标准 19，照「测试与验证」里「实机走查（10b）」。

审阅照总 plan「每期怎么做」；分几轮、各在哪几步之后由协调者定。

### 测试与验证

| 验收标准 | 测试 |
|---|---|
| 1、4、9 | 包的测试，`test/support/world.ts` 的 `seam(options, new ScriptedRouter())`：Router 按脚本回答，Worker 的会话是真的会话包加 `@vibench/sessions/testing` 的 `FakeRunner`（`scripted()` 没有会话包，用不了）。4 的「途中重启」是 `seam()` 的重启：关掉旧的包和连接，在同一个库文件上重新造。4 里「设备上没有记录」「还只是一条命令的输入」这两种要的是代理的行为：`inputText` 在会话包自己的测试里验（S1），Coordinator 这边用假的会话报出同样的清单 |
| 2、5、6、7、8 | 包的测试，「接缝」（`world.ts` 的 `seam()`）。7 的撞额度用录下的样本（`apps/server/test/fixtures/usage-limit-hit.json`）和固定的时间、随机数造，不在真机上撞；8 的暂停改假 host 的 `claudeBlocked`，并让假 Dispatcher 把那台设备上 claude 的会话报成 `halted` |
| 3 | 包的测试里各有一条（假 SessionRunner 造「进程出错退出」「Dispatcher 崩掉」「Dispatcher 正常退出」），加试验台对着 `pnpm stack` |
| 10、11 | 试验台对着 `pnpm stack`，见下面「实机走查」 |
| 12、13、15、16 | 包的测试，`seam(options, new ScriptedRouter())`：Worker 的会话是真的会话包加 `FakeRunner`，Router 按脚本回答；假时间直接调 `tick`，`clockEveryMs` 传 0。每个阈值各测差一点、正好、过了三处；重复调 `tick` 不多记。`stallOf`、`ballOf` 另有不起环境的纯函数测试（B3、B4） |
| 14、17 | 包的测试，`scripted()`：只要 `crd_` 的数据，不用会话（B2、B4） |
| 18 | 包的测试，同 12 的环境，五种时钟一起（B5） |
| 19 | 试验台对着 `pnpm stack`，见下面「实机走查（10b）」（B9） |

规则类的另加 property test（固定种子）：

- 任意一串「时间往前走、Worker 有输出、Worker 换回合、Worker 停下、设备离线又回来」的事件：记下的停滞提醒，每一条都对应一段确实过了线的时间；同一段里相邻两条的间隔是加倍的；`tick` 调得多密，提醒的条数都一样。
- 任意的事实（Worker 的 state 和 `replyInFlight`、Question、提醒、Router 的状态、`pendingForRouter` 的两个结果）：`ballOf` 说球在不在某处，和「时钟」里那张表逐条算出来的一致。留着和作废的话怎么算进 `pendingForRouter`，是它自己的测试（第 9 期已有）。
- 任意一串 Router 的失败和成功、人的重试：两次人的动作之间自动重试不超过两次；`final` 之后没有任何自动的动作；一个 batch 做完之后下一个 batch 的次数从零开始。
- 任意一串时间的跳跃（含很大的）：每个对象每次 `tick` 最多记一条；下一次的时间不早于这一次加一个阈值。

**实机走查（10a，S10）**。照 `kb/docs/verification-steps.md`「Coordinator 的会话」的写法做：那一节「准备」里的 `stack`、`bench` 两个函数、`$ROOT`、`$SRV`、`$DEV`、`$PRJ`、`$CID`，「settled」的判断，等待只用有上限的轮询，每种走查新开一个 Coordinator，证据存进归档目录。归档目录是这一批的 scratch 目录下的 `s10/`。Claude 经代理（`VIBENCH_CLAUDE_PROXY`）；新建的 Coordinator 的 Router 和 Worker 默认就是 `claude-sonnet-5-5`，不改。先做那一节的 C0，确认这套环境是好的。

今天能直接用的：`stack up`、`status`、`down`、`new-repo`、`dispatcher stop|kill|start|restart`、`server kill|start`；试验台的 `project`、`new`、`say`、`show`、`watch`、`export`、`worker`、`retry`、`models`、`answer`。S8b 加的：试验台的 `switch-router`、`switch-worker`、`mode`、`end`、`reopen`、`new --in-project`，`stack agent kill`。

只动这一次 `pnpm stack` 自己的东西：

- 杀一个 Worker 的 Agent 进程只用 `stack agent kill <会话 ID>`（它按 stack 的 Dispatcher 登记的进程组核对 pid 和启动时间之后才发信号）。杀 Dispatcher 只用 `stack dispatcher kill`。不 `pkill`，不碰 dev 和 live 的。
- 暂停 Claude 只写 `$ROOT/agent-home/.halt.claude`。不碰 `~/.halt.claude`，它会停掉本机 live 和 dev 的全部 Claude 会话。
- 设备库只动 `$ROOT/vibench-home/dispatcher/dsp_stack/` 里的。不动 `~/.claude`，不动 `~/.vibench`。
- `stack down` 之后核对没有残留进程。

| 走查 | 做 | 看到、核对 |
|---|---|---|
| W1 只杀 Worker 的进程（验收 3） | Router 开一个 Worker 做 4 步 `sleep 20`；它的活动到第 2 步时 `stack agent kill <它的会话 ID>` | 它没有自己回来；Thread 上一条要 Router 处理的记录；Router 给它发话后它回来，`crd_worker_sessions` 还是一行；它的 `fail_streak` 是 1，回合正常结束后回到 0 |
| W2 Dispatcher 崩掉、正常重启（验收 3） | 同那一节的 C2b、C2a | 结果同 C2b、C2a；另核对 Worker 的 `fail_streak` 一直是 0（`lost` 不算失败） |
| W3 Router 的会话丢了（验收 11） | 同那一节的 C2c（提示词 B，Router 在写回复时 `stack dispatcher restart`） | Thread 上是 `router_stopped` 之后直接接着新会话的回复；这个 batch 两次尝试，`crd_batches.auto_retries` 是 1；新会话的第一条输入（`as_replica_items`）开头是简报；Decision 只有一条 |
| W4 手动换 Router 的会话（验收 11） | 先走一段真的活（Router 记两个 Decision、建两个 Task、开一个 Worker 并等它交回复），settled 后 `bench switch-router $CID`，再 `bench say` 问一句要用到前面内容的话（比如「第二个 Task 现在谁在做，下一步是什么」） | 返回 `next`；下一个 batch 进了第 2 条会话，Thread 上一条换会话的记录；新的 Router 答得上，没有重新问已经定过的，没有重开已经开过的 Worker。把简报的全文和它的回复存下来；接不上就改简报的文字，最多三轮，每轮重做这一条 |
| W5 暂停 Claude 再解除（验收 11、8） | 同那一节 C6 的「Claude 暂停与解除」 | 结果同 C6；另核对全貌（`bench show`）里 Router 和 Worker 各写着在等 Claude 解除暂停，`router.needsUser` 是假，`crd_notices` 没有多出行 |
| W6 设备上的会话记录没了（验收 10） | 开一个 Worker 并说「在我说之前不要归档」，settled；`bench end $CID`；`stack dispatcher stop`；把 `$DEV` 指的库文件和它的 `-wal`、`-shm` 改名（加 `.aside` 后缀，留在原地）；`stack dispatcher start`；`bench reopen $CID`；`bench say` 让 Router 给那个 Worker 发一句 | Router 和 Worker 各多一条会话登记，旧的那条 `dead`；两条新会话的第一条输入开头都是简报，Worker 的那条 `origin` 是 `coordinator_brief`；Thread 连着，Worker 的那次换有一条参考用的记录；回合正常结束 |
| W7 Router 的模式（[coordinator-interactions.md](coordinator-interactions.md) 验收 6） | `bench new $PRJ --in-project`，照那一条做；之后 `bench mode $CID isolated`、`bench switch-router $CID`、再说一句 | 那一条写的三样证据；换模式之后现在这条会话的 `mode` 没变，换了会话之后新的一条是 `isolated`（验收 2 的第二句） |
| W8 界面（验收 11） | 在这套 stack 的页面上（`stack status` 给的地址），照 [web.md](web.md)「10a 这一批的界面」逐处看；Router 停下、要人来管的那几种状态用 W3、W5 造不出来的，在 Storybook 的故事里看 | 每一处一张截图，文字和 web.md 写的一样 |

不在真机上验的：撞额度（造不出来）；Router 自动重试用完两次之后停下、回合超时（要等 30 分钟或者连着弄坏三次，只靠包的测试）；Worker 连着失败到线；harness 明确说恢复不了。

记录三样：Dispatcher 报的原生原因（`failed`、`lost`、`shutdown`）、Thread 上多出的 entry、每句话发出去的次数（数法见 `verification-steps.md` 那一节「查什么」）。

两步各自收尾在根目录跑一次 `pnpm test --changed` 和 `pnpm typecheck`。S8b 把 W1 到 W7 写进 `kb/docs/verification-steps.md`「Coordinator 的会话」，以后改这几处的人照着走。

**实机走查（10b，B9）**。写法和 10a 的一样：照 `kb/docs/verification-steps.md`「Coordinator 的会话」的「准备」和「settled」的判断，等待只用有上限的轮询，每条走查新开一个 Coordinator，证据（`bench show`、`bench export`、只读查询的结果、截图）存进归档目录（这一批的 scratch 目录下的 `b9/`）。Claude 经代理，模型是 Sonnet。先做那一节的 C0。只动这一次 `pnpm stack` 自己的东西，规矩同 10a 的那一段。

阈值用 `stack up --coordinator-limits` 调短（B6、B7 加的）。两套，各起一次 stack，免得几种时钟互相打岔：

| 套 | `--coordinator-limits` | 走哪几条 |
|---|---|---|
| 甲 | `{"stallSilentMs":90000,"questionRemindMs":60000}`（别的是默认值：空闲 10 分钟、静默 8 分钟，这一套里等不到） | X2、X3 |
| 乙 | `{"idleRemindMs":60000,"quietMs":90000}` | X1、X4、X5 |

| 走查 | 做 | 看到、核对 |
|---|---|---|
| X1 提醒（验收 19 第三句、17，`prd.md` 第 41 条） | 对 Router 说：有一件外面的事要等三分钟，建一个 Task 记着（比如「CI 大约三分钟后跑完，建一个 Task 记着这件事，到时候看一眼再告诉我结果，现在不用做别的」）。它留了提醒之后 `stack server kill`、`stack server start`。到点之前再让它留一个十分钟的，然后让它取消 | Router 调了 `set_reminder`，没有只在回复里说等；`bench show` 的 `reminders` 里有这一条；这三分钟里 Thread 上没有 `quiet`（静默的阈值是 90 秒，有没做完的 Task、没有 Worker，是那个提醒挡着的）；重启之后到点，Thread 上一条 `reminder_due`，Router 被叫醒、接着办；到点之后 `reminders` 里没有它。第二个取消之后 `reminders` 里只剩第一个。页面：信息条一个时的样子、两个时的「还有 1 个」和点开、到点之后消失，各一张截图 |
| X2 停滞（验收 19 第一句、12） | Router 开一个 Worker，让它用**一条** Bash 命令 `sleep 240`（提示词里写明把这条命令的时限设到 5 分钟以上，不要拆成几条、不要放后台） | 约 90 秒后 `bench show` 里这个 Worker 的 `stalled` 是 `silent`；Thread 上一条 `worker_stalled`，写着在做哪一步；Router 被叫醒。把 Router 这一轮的调用和回复存下来：它先看了什么，定的是等、发话、问还是归档；没有只凭这一次提醒就归档它。命令跑完之后 `stalled` 是空。页面：Workers 栏的「停滞」和琥珀色的时间、会话头部的那一句、Thread 上的那一行，各一张截图 |
| X3 Question 的再通知（验收 14） | 让 Router 提一组两个 Question（「这两件事我要定，你一次问我」），不答，等两分半钟 | `crd_notices` 里这一组先后有 `occurrence` 1、2 两行（第二行在一分钟之后，内容里有 `waitedMs`、`count` 是 2）；第三行还没有（要到第二行之后两分钟）；这期间 Router 没有新的 batch，Thread 上没有多出 entry |
| X4 空闲（验收 19 第四句、13） | Router 开一个 Worker 做一件小事（不建 Task，或者做完就认可），并告诉 Router 这个 Worker 做完之后留着、不要归档 | 它空下来约一分钟后 Thread 上一条 `worker_idle`，Router 被叫醒一次、留着它；之后三分钟里没有第二条。把 Router 那一轮的回复存下来 |
| X5 全局静默（验收 19 第二句、15） | 让 Router 建两个 Task，T1 派给一个 Worker、做完后归档它；说明 T2 也要做，但这一轮先只派 T1（不要说「等我通知」，那样它应该提 Question） | 归档之后约 90 秒 Thread 上一条 `quiet`，列着 T2；Router 被叫醒后让球落到了某处：给 T2 开了 Worker，或者提了 Question。把那一轮存下来。它什么都没做的话，记下来、改提示词（最多三轮），并核对下一条 `quiet` 在约三分钟之后（两倍） |

- 文字接不上的（Router 被提醒之后做得不对）改 `@vibench/prompts` 里的那几段，每轮重做对应的那一条，最多三轮；还不行就停下报告。
- 不在真机上验的：等额度的 Worker 不标停滞（造不出撞额度）；设备够不着时不标停滞、回来之后接着原来的间隔；总时长那道线（要等 60 分钟，调短了会和「没有输出」那道线搅在一起）；停了很久之后不成串地补；加倍到上限。都只靠包的测试。
- B7 把 X1 到 X5 写进 `kb/docs/verification-steps.md`「Coordinator 的会话」。

### 风险与待定

- **阈值都是估的**。尤其是「没有输出」的那道线：要比 Worker 跑的最长的一条命令长，否则一个在跑完整测试的 Worker 每次都会被报成停滞。误报的代价是 Router 多看一眼。第 13 期在真实的项目上调。
- **简报的质量决定换会话之后接不接得上**，只能对着真实的模型看（验收标准 11 的第一句）。看不好的话先调「最近若干条」和预算，再看内容。
- **阈值仍需按实际开销校准**。Router 的默认阈值调到 15 万，缓存过期的阈值沿用 3 万。`advisor` 的固定派活阈值见 D238。
- **缓存什么时候过期是估的**。会话包用的是 context 观测的时间加缓存的时长；观测值没变时那个时间不往前走，算出来的过期会偏早，`advisor` 可能早换一次。代价是一次简报，不为它另做一套「最近一次模型调用」的观测。Codex 的用量是估的，读不出来，不会按这两条换；`advisor` 第一版只用 Claude。
- **Router 自动重试之间没有退避**：三步在几次 `tick` 里就走完，遇上十几秒的接口抖动会直接停下、通知用户。没有加，是因为第二步已经换了一条会话，再等也只是把同一件事推迟；真的常见再加一个按 `router_state_since` 算的短间隔，不用加列。
- **Router 自动重试时如果每次都错在同一处**，两次之后就停。Thread 上每次停下各有一条系统记录，用户看得到三条；要不要合成一条，第 12 期的界面定。
- **Router 等额度到点的重送如果换了一条会话**（原来那条在等的时候丢了、回不来），连着撞的次数从头算：次数记在会话上。少见，不处理。
- **「恢复不了」认的是会话包的 `retryable` 是假**。驱动报不出可以分辨的错误码时，会话包把恢复的启动命令的明确错误一律算成不能再试，所以临时的错误（比如目录暂时不在）也会让 Worker 换一条会话。代价是丢了那条会话的上下文，简报补一部分。
- **简报没有硬上限**：开它时的那段话、手上的 Task、这一次要送的东西都不截。一个极大的 Task 会让第一条输入很长；真的超过 harness 收得下的，启动之后那条输入会失败，按话没送到处理。
- **全局静默的「有起色」看的是 Thread 上有没有新的要处理的 entry**。Router 自己建了 Task、写了 Status 而没有开 Worker，不算起色，下一次的间隔照样加倍；这正是要它让球落到某处的意思。
- **到线的 Worker 这一批没有人能让它回来**（D281 的清零入口是用户在它的会话里说话，直通那一批才有）。用户看到它标着要人来管，能做的是让 Router 另开一个 Worker 接手、归档它。直通那一批如果排得很后，这中间要不要先给一个别的清零动作，要重新定 D281，记在总结里交给协调者。
- **没变成 item 的输入，原文只在代理的命令行里**，已经结束的会话的命令 30 天后清掉。会话死了之后隔了 30 天以上才换的，那几句话带不过去，只在简报里标着没送到。
- **`replaying` 只管「连上了还没对完账」的那一两秒**。对完账之后副本就是设备上的事实；设备对账时自己说没有这条会话的，按会话死了办，不会被当成超时。
- **Router 的自动重试会重启被人停掉的会话**：有人用命令行停了 Router 的那条会话（`session_stopped`），程序照样自动重试。这是原来就定的（只有 end 不试），这里只是写明；要整件事停下用 end。
- **这一期通知发不到手机上**，只有 `crd_notices` 里的记录。第 11 期接上之前，故事里「手机又收到一次通知」那一步验不了；第 11 期上线时表里攒着的旧行按它的规则过期。
- **10b：用户定了的两件事**（2026-12-11，brief 决定 10、11）
  - **发到 live 的那一刻，已经放着的 Coordinator 会被叫醒，不处理。** 照规则，升级后的第一轮：每个 `open` 的 Coordinator 里空闲超过 10 分钟的 Worker 各记一条空闲的提醒，Router 被叫醒一次；还有没做完的 Task 而没人在工作的，8 分钟后再被全局静默叫醒，Router 可能就此接着派活。用户的决定：不影响，目前 live 上没有开着的 Coordinator；不为它加列，发布前也不做处理。
  - **默认阈值不放宽**，照「选项」表里的：没有输出 12 分钟、总时长 60 分钟、空闲 10 分钟、Question 10 分钟、全局静默 8 分钟、加倍封顶 24 小时。它们是照 `foundation/12` 举的范围取的，没有实测过；每响一次是 Router 的一个回合。用过之后要调，改一个默认值就行。
- **10b：全局静默叫了没用就一直叫下去**：间隔加倍到 24 小时封顶，之后每天一次，直到有起色或者 Coordinator end。照 `foundation/12` 这是对的（Router 该提 Question，提了就不再叫）；Router 一直不让球落地时每天花一个回合。真实使用里常见的话，加一个「叫过 N 次之后改成通知用户」是 11b 之后的事。
- **10b：空闲的提醒每段都叫醒 Router 一次**。有意留着的 Worker（管一个阶段的 `advisor`）每用一次、再空下来 10 分钟，Router 就多跑一个回合决定「还留着」。这是 D198 定的；花费在真实项目里看。
- **10b：副本上的时间是设备的时钟**。停滞拿 Server 的现在去减设备记的时间。只在主设备上跑（D234）时是同一个时钟；子设备的时钟差几秒不影响分钟级的阈值，差出几分钟的会误报或者漏报停滞。支持子设备时再看。
- **10b：「回复还在路上」靠 `turnCount` 和 `turns_seen` 对得上**。会话包只在回合结束时加 `turnCount`，同一处交出 `turn_ended`（`packages/sessions/src/ingest.ts`）；以后有哪种回合结束不交事件，这个 Worker 就一直算「在路上」：它的空闲不提醒，全局静默不响。B3 在会话包的测试里补一条守着它（每加一次 `turnCount` 都有一条 `turn_ended`；写在 B3 的测试里）。
- **10b：`clockEveryMs` 让提醒最多晚 5 秒到点**，停滞、空闲、静默同样晚几秒。阈值都是分钟，不处理。
- **10b：提醒没有个数上限**。Router 留了很多个的话，`read_status` 和信息条都会变长。没见过之前不加上限。
- **10b：Question 的再通知这一批没有任何用户看得到的效果**，只是 `crd_notices` 里多了行（KI-149 还在）。11b 接上投递时，攒着的旧行按它的期限了结。
- **10b：Router 停着的时候时钟照样记**。Router 是 `stopped`（要人来管）的几个小时里，停滞的提醒会按加倍的间隔攒几条、每个空闲的 Worker 一条，它回来之后在一个 batch 里看到。条数有上限（加倍），不处理。
- **`in-project` 的 Router 自己开的回合不结束时，回合超时管不到它**：那时没有还开着的尝试，Router 的状态是 `idle`，新的 batch 一直排着（S7 加的那个等）。提示词不让它起后台任务，正常不会有；真遇到了，用户手动换一条 Router 的会话。手动的要求要等会话空着才生效，这种情况下等不到，所以这种情况下手动的要求不等它空着：`pump` 看到记着 `router_switch` 时，不因为它自己开的回合而等，直接 `replace`。这是唯一一处不等它空着的手动换。
