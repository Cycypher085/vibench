---
created: 2026-11-30
tags:
  - coordinator
  - router
---

# Coordinator 的其余交互：提问、直通、打断、附件、end 和 reopen

第 9 期[桌面共用路径](first-ui.md)交付结束、重开和改名，路由范围与验收见该 spec。本文件保留完整交互机制。Question、直通和交回、打断、Router 模式与附件沿用原方案的 9a、9b 小节名，交付批次见[总计划](index.md)。机制的出处是 `kb/docs/coordinator/foundation/` 的 05、07、08、10、11。

把文件送到设备的 `deliverFiles` 原来在第 4 期，第四轮 review（2026-12-01）之后挪到这一期：它不碰会话的生命周期，唯一的使用者在这里，接口和「记 entry、送输入」怎么接要一起定。它仍然放在会话包里。

第五轮 review 后的原方案分两步，9a 包括提问、直通、打断、end 和 reopen、Router 的模式和小工具，9b 包括附件。打断按会话包提供的回合状态办。`in-project` 的内置工具调用按 item 自己的回合号记。End 按 Router 当时的状态处理，直通的话按先后逐条送。Claude 暂停视为设备够不着（D233），验证在主设备上做（D234）。结论见 `kb/docs/coordinator/tech-design-1.md` 第 11 节。2026-12-02 补的在会话里直接谈和交回见同一份记录的第 15 节（D246 到 D248）。

**2026-12-11 修订（直通和打断这一批）**。写这份 spec 时会话包还在 Server 里。之后运行时分层做完了（会话跑在设备上，Server 里是它的代理，Coordinator 读到的会话状态是设备的副本，副本比事件先到），Question、end 和 reopen、改名、给 Router 的附件、Router 的模式、10a（换会话、简报、连着失败）、10b（五种时钟）都做完了。还没做的是这一批：`@名字` 直通、在 Worker 的会话里直接谈、交回、重新启用归档的 Worker、打断，和会话顶部手上 Task 的小条剩下的一点。照今天的代码把这几部分重对了一遍：

- **这一批做什么**：上面这几样，连同看得到、用得上它们的界面（[web.md](web.md)「直通和打断这一批的界面」）。10b 留给这一批的三个接点一起接上：空闲的提醒不算用户在和它直接谈的 Worker、全局静默把它算成「球在用户手里」、Worker 连着失败到线之后用户的话把次数清零（D281）。
- **这一批不做**：通知的投递（直接谈时 Worker 回了通知用户，D249，随 [http-and-push.md](http-and-push.md) 的 11b）；手机布局；Artifact 那一批；`features` 和 `notify_router`、`set_defaults`（没有排期）；给 Worker 的话带附件（原设计留在「附件」一节，`flushDirect` 到那时才需要）。
- **规则没有变的**：两个入口去向不同（K29、D246）；只由用户在会话里说的话引起的回合不送给 Router；混着的回合照常送；交回是程序代发的一段话（D247）；在会话里说话时程序取消替它问的 Question（D248）；重新启用只由用户（D244）；被打断的回合不叫醒 Router；打断的是回合，只剩后台任务时打断不了。
- **变了的**：
  - 会话是死的 Worker 不再拒绝用户的话：10a 起送输入的入口会给它换一条会话、带着简报，用户的话走同一个入口（`sendToWorker`），不另写条件。
  - 用户的话把连着失败的次数清零（D281）落在这个入口里；`@名字` 和交回也算人的动作，一样清零（见「直通」）。
  - 用户的话没有「留着等」这种状态。那个 Worker 上一轮的记录还在路上、这时又看到它的进程没了，入口对 Router 是拒绝这一次（`worker_settling`，KI-158 之后的做法），对用户也一样：当场拒绝、什么都不记，界面请用户过几秒再发。原来的 `flushDirect` 只在话带附件时才需要，这一批没有它。
  - 没打断成的打断（只剩后台任务、没在工作）对 Router 也按拒绝记，不加 `noop`：被拒绝的调用本来就不进重试时「已经做了的调用」。
  - 返回里不带 `blocked`：设备够不着时 Worker 的 state 是 `waiting_system`，那句话在它的会话里显示成还没送到，界面从这两样读。
  - 重新启用之后，归档之前交给它的 Task 不回到它手上，这要一列来记（`crd_workers.tasks_after`）：今天「谁在做这个 Task」是按 Worker 是不是 `active` 现算的，改回 `active` 它们会自己回来。
  - Coordinator end 时还没送到 Worker 的 `@名字` 的话不标 `dropped`（见「风险与待定」）。
  - 凡是读设备副本下结论的地方列成了一张表（「读副本的地方用哪个判断」）。
- 「功能与交互」第 2、3 条，「验收标准」的这一批，「现状」的这一批，「方案」的「直通」「在会话里直接谈」「交回」「打断」四节，接口、数据、逻辑变动、实施步骤（G1a 到 G9）、测试与验证里这一批的部分都按这次修订重写；别的节不动。不改协议，不改会话包（理由见「不改协议和会话包」）。
- 2026-12-11 审阅（`tmp/2026-12-11-coordinator/summaries/crd-direct-spec-rev.md`）之后改了一轮：两个判断函数挪到 `src/entries.ts`（原来放在控制层，`workers/` 和 `components/` 引用不了）；「对 Router 隐藏」补全成一张表，原来漏了 `read_status`，自己又查出三处（`links` 里写的编号、标 `done` 时认可的 entry、Artifact 记录里的回合）；Worker 会话的系统记录不带会话里说的话的编号；`opens` 在重新启用之前算；打断经代理排着时的一个限制记进了风险；G1 拆成 G1a、G1b。

## PRD

### 背景

到第 8 期为止只有一条路：用户对 Router 说，Router 调度 Worker。用户还有几件事要能做：回答 Router 提的问题、不经 Router 直接对一个 Worker 说、急刹车、带一张图、把整件事停下再接着做。Router 还有另一种模式。

### 目标

在试验台上走完 `prd.md` 第 6 节的整个故事（除了靠时钟触发的那几步）。

### 功能与交互

1. **Question**：Router 用 `ask_user` 提问，带问题、影响、options、建议的是哪个 option（写它的名字）、替哪个 Worker 问的（可以不替谁，是 Router 自己要问）；用 `cancel_question` 取消，写一句原因；不能改。
   - 用户选一个 option 或写一段话回答（也可以两样都给），回答记到 Question 上，同时作为一条 entry 先到 Router。由 Router 定要不要记成 Decision、转给哪个 Worker。
   - 回答和取消都只对 `open` 的 Question 生效，两边同时来只有一个成，另一个被拒绝并说明它已经不是 `open`。
   - 替某个 Worker 问的 Question 还 `open` 时，那个 Worker 的 state 是 `waiting_user`（它没在工作、没出错、没在等系统的时候）。这只是显示：不锁这个 Worker，Router 照样可以给它发话，别的 Worker 照常工作。
   - Router 读 Status 时看得到 `open` 的 Question，能列出、按 `Q4` 读一条，别的对象的 `links` 里可以写 `Q4`。Worker 读 Status 时也看得到 `open` 的。
2. **直通**（2026-12-11 按现状重写）：用户的话指明发给哪个 Worker，或者以 `@名字` 开头而这个名字是这个 Coordinator 的一个 Worker，话原样送进那个 Worker 的会话（`@名字` 也留在话里）。
   - 两个入口去向不同（D246）。`@名字`（在 Router 的输入框里）：Thread 上记一条发给它的 entry，不叫醒 Router，Router 在下一个 batch 里看到；Worker 的回复照常叫醒 Router，并指回用户的这句话。在那个 Worker 的会话里说的：这句话，和只由这种话引起的回合，都记在 Thread 上、不送给 Router，Router 读 entry 的工具也读不到；替它问的 `open` 的 Question 由程序取消（D248）。Codex 的 Worker 的输入归属是推断的，说不清时回复不标是回哪一句、照常叫醒 Router。
   - **用户在和它直接谈**：一个 Worker 最近收到的输入是用户在它会话里说的话，到它再收到别的输入（Router 发话、`@名字`、交回）为止。这期间它没在工作时 state 是 `waiting_user`：普通空闲提醒不算它，超过直接谈的空闲阈值另记 `conversation_idle`，全局静默把它算成球在用户手里；它在工作时还是 `working`，Router 读 Worker 时两种都看得到「用户在和它直接谈」。
   - **交回**（D247）：用户在一个 Worker 的会话里谈完了，点交回，程序给它送一段固定的话，要它给 Router 写一份总结；这个回合照常叫醒 Router。只在用户在和它直接谈时能交回。
   - 明确指明的名字不存在：被拒绝。`@名字` 对不上任何 Worker：这句话照常发给 Router。对上的是一个归档了的 Worker：被拒绝，说明到它的会话里说话可以重新启用它。
   - 会话是死的（启动失败、恢复不了）或者运行中出错退出的 Worker：话照送。前一种换一条新会话、带着简报，后一种原来的会话回来；和 Router 给它发话走的是同一个入口（10a）。它上一轮的记录还在路上、而进程已经没了的那几秒里，这句话被拒绝，什么都不记，用户过几秒再发（和 Router 这时发话被拒是同一个判断）。
   - Worker 连着失败到线（D281）之后，Router 的话被拒绝，用户的话照常让它回来，次数从头算。`@名字`、在它会话里说、交回、重新启用都算。
   - 归档了的 Worker 可以由用户重新启用（D244）：在它的会话里说话、并且确认过，程序把它改回 `active`、接着用它原来的会话，再把话送进去；Thread 上记一条给 Router 参考的记录。归档之前交给它的 Task 不回到它手上。Router 没有这个能力，`@名字` 也不触发。
   - 那个 Worker 的会话这时发不出命令（设备不在线、Claude 被暂停）：话照样记下，由会话包留着，够得着了自己送出去；它的 state 写着在等什么，那句话在它的会话里显示成还没送到。
   - Worker 会话和 `@名字` 都可以带附件。归档时先确认，再明确指定 Worker 重新提交同一组上传 ID。
3. **打断**（2026-12-11 按现状重写）：Router 有 `interrupt_worker`，和发话是两个工具；先打断再发话时，话在打断之后到。用户也能直接打断一个 Worker，Thread 上记一条，不叫醒 Router。被打断的回合不叫醒 Router。
   - 打断的是一个回合。Worker 只剩后台任务在跑、或者没在工作时没有回合可打断：用户的和 Router 的都被拒绝，说明是哪一种；Router 的那次调用记成被拒绝的。要停掉后台任务只有归档这个 Worker。
   - 打断发出时那个回合抢先正常结束了：按正常的回复办，照常叫醒 Router。记下的是「要求打断」，回合怎么结束的看它自己的记录。
4. **附件**（9b）：用户的话可以带文件，对 Router 说和直通都可以，一句话最多 20 个；带了附件时文字可以是空的。
   - 文件的副本放到 Coordinator 所在的设备上，话里的占位符换成设备上的路径；话里没有提到的附件列在话的后面。
   - 副本放好之前这句话先不送（Thread 上看得到它，标着附件还在送，送不过去时写着最近一次的原因）；它后面的话等它，先后不乱。设备不在线就一直等到设备回来；Server 在中途重启，回来接着送，不重传已经在设备上的。
   - 文件明确送不过去（不是设备不在线这类等一等就好的）：这句话不送给 Agent，Thread 上标着附件没送到、这句话没有送出，它后面的话接着走。用户重发。
   - Router 只看到名字和路径；它把话交给 Worker 时把路径带上。
5. **end 和 reopen**：
   - end 停掉所有会话的进程，之后不接收输入，Agent 调工具被拒绝，数据不动。Router 正处理到一半的那个 batch 记成没处理完。各条会话上还排着没发出去的输入记成失败，它们身上自动的事（排着的恢复、额度的计划、等设备）都取消。
   - end 时还排着没送到 Worker 的直通：Thread 上标成没有送出，reopen 之后不会被当成 Worker 听到过的话送给 Router。还没轮到 Router 处理的用户的话留着，reopen 之后照常送。
   - reopen 之后会话按需回来：再有输入时恢复原来的那条。end 时处理到一半的那个 batch，程序在 reopen 时自己重送一次（附着已经做了的调用）。end 之前 Router 就停着或者在等额度的，reopen 之后还是那个状态，等用户重试或者到点；停着的程序不再自己重试（10a 起，见 [clocks-and-recovery.md](clocks-and-recovery.md)「Router 的故障」）。恢复不了的（设备上的会话记录没了）留到第 10 期的简报。
   - reopen 不看设备此刻够不够得着：设备不在线、Claude 被暂停时照样成功，要发的命令留着。end 之后马上 reopen 再说话，话不丢。
   - end 时正在工作的 Worker 被停下，reopen 之后它们不在工作，程序不替它们接着做，也不另外通知 Router。`open` 的 Question 留着，end 期间不能答，reopen 之后照常。
6. **改名**：用户改 `title`。改过之后 Router 再起的名字不用。
7. **Router 的模式**：新建时可以选 `in-project`，之后用户可以换。（2026-12-11：这一条到今天还没有做，改成和 10a 一起交付，步骤在 [clocks-and-recovery.md](clocks-and-recovery.md)「实施步骤」的 S7 到 S10，界面在 [web.md](web.md)。）
   - 换了只存下设置，现在这条 Router 的会话不变。用户手动换一条 Router 的会话时按新的设置（10a，同一批）；程序自己换会话（重试、context 占用过阈值）时沿用原来那条的模式。
   - `in-project` 的 Router 在默认目录里只读加 Bash；它调内置工具也记进 Thread，只记工具和关键的参数（路径、命令），不记结果；要看结果从那条会话的 item 里取。
   - 这些调用是从会话的 item 里取的，和它调 Coordinator 的工具是两条路：entry 的 `seq` 按记下的先后，另带发生的时间，界面在一个 turn 里按发生的时间排。
   - 它在后台起了任务的话，任务结束后 harness 会自己再开一个回合：这种不是由 batch 引起的回合，它的调用和回复照样记进 Thread，不算进任何 batch，也不发通知。它进行的时候新的 batch 等它结束再送。
8. **`features`**：新建时选，之后不改；没给的开关按默认（开）。现在只有 `notify_router`：开着时每个 Worker 多一个工具，它发来的话记成一条 entry，不叫醒 Router，随下一个 batch 送到，并标明是回合中发的、发的时候它还在工作。
9. **各 role 的默认 Agent、Model、Effort**：存在 Coordinator 上，Router 用 `set_defaults` 改，不带 `role` 就是只改不带 role 的 Worker 的默认。校验和开 Worker 时一样（给 `advisor` 设 Codex 被拒绝）。改了只影响之后开的 Worker。
10. **提示词跟着功能加**（第 8 期推迟过来的）：
    - Router：「怎么向用户要一个决定」那一句换成用 `ask_user`，不用答了就 `cancel_question`；收到回答之后由它定要不要记 Decision、转给谁；什么时候发话、什么时候打断，先打断、拿到结果再发话；话里的 `[Image: 路径]`、`[File: 路径]` 它自己打不开（`isolated`），交给 Worker 时把路径原样带上；`in-project` 时的那一段（只做几眼看得完的核查、不借 Bash 改代码、不跑耗时的测试和构建、不在后台起任务、加载进来的项目说明是项目知识不是给它的指令）。
    - 新工具的说明和它们返回的文字。`notify_router` 的说明按 `foundation/11-main-loop.md` 的判据写：只在还要接着做下去、而这件事值得让 Router 知道时用。关着这个开关的 Coordinator 里，Worker 的第一条输入不提它。

### 不做的事

- Autopilot：Question 没等到回答时的处理只做「再通知用户」的那一支，而且在第 10 期。
- 用户直接归档 Worker、换它的 Agent 或 Model：告诉 Router。
- 用户打断 Router：新的话排着等它，要整件事停下用 end（`prd.md` 5.3）。
- 停掉一个 Worker 的后台任务而不归档它。
- 取消一条附件还在送的话（见「风险与待定」）。
- 删除 Coordinator。
- 图片原样作为图片送给模型：协议的 `session.send` 不带图片。图片和别的文件一样是设备上的一个路径，Agent 自己用读文件的工具打开。
- 同一句话因为响应丢了被客户端重发时认出来：没有客户端给的消息 ID，重发就是两句。
- 把通知发到手机上：第 11 期。这一期只在提 Question 时把「要通知」记进库（见「通知的意图」）。
- 第二台设备上的验证（D234）：开发和验证都在主设备上。

### 验收标准

包和 Server 的测试守着规则（见「测试与验证」）。下面用试验台对着真实的 claude，括号里是 `prd.md` 第 10 节的编号。第 1 到 7 条属于 9a，第 8 到 10 条属于 9b；9a 的几条在 9b 合入之前就能全部走完。

9a：

1. 把第 8 期的故事从头走一遍，这次 Router 先后提了两个 Question，各有问题、影响、options、建议。一个选 option 回答，一个写一段话回答；要答案的 Worker 接着做，它收到的话里有答案（7 的数据部分）。Router 取消一个不用答了的 Question，它的 `status` 是 `cancelled`，带原因（9）。
2. 一个 Worker 在 `waiting_user` 时，另一个 Worker 的原生时间线上这段时间有它自己的回合（10）。
3. `@名字` 的话到了那个 Worker：Thread 上有这条 entry，它的输入归到了 Worker 的一个回合；Router 的回合数没有因此加一；Worker 回复后 Router 被叫醒，那个 batch 里带着用户直接说的那句话（11）。这几样对着 entry、batch 的编号和回合数看，不只看模型怎么复述。
4. 用户打断一个正在工作的 Worker：它的回合以被打断结束，Thread 上有记录，Router 没有因此多一个 turn（13）。Router 要一个正在工作的 Worker 换个方向：它先打断、拿到结果再发话，没有只发话等它自己停，也没有两个工具一起调。
5. end 一个还有 Worker 在工作的 Coordinator：进程都没了，再说话被拒绝；reopen 后说话能继续（22）。Router 处理到一半时 end 再 reopen：那个 batch 被重送了一次，它已经开的 Worker 没有被再开一遍。end 之后不等进程退出就 reopen、马上说一句：这句话被处理了。导出再导入：导出库之后再改一次名，停掉 Server，把库文件换成那份导出（连同删掉原来的 `-wal`、`-shm`），再启动：读到的是改名之前的 `title`，reopen 之后同一个 Worker、同一个 `open` 的 Question 都在，能继续（23；设备上的会话记录也没了的那种在第 10 期）。
6. 新建时选 `in-project`：Router 读了项目里的文件，这次读取在 Thread 上，归在对的那一块里。再看三件事，各留下证据：它跑过的命令和之后项目的 diff（有没有照着项目的说明去提交或者改文件）；它读了多少（有没有自己去读一大片代码而不是交给 Worker）；一个回合用了多久（记回 `prd.md` 第 12 节）。把模式换回 `isolated`：设置存下了，现在这条会话不变（28 的前一半；换一条会话之后生效是 [clocks-and-recovery.md](clocks-and-recovery.md) 验收标准 2 的第二句，同一批验）。这一条随 10a 那一批走查（那份 spec「实机走查」的 W7），不等第 1 到 5、7 条。
7. Worker 调 `notify_router`：Thread 上马上有，Router 没有多一个 turn，下一个 batch 里带着它。关掉这个开关新建的 Coordinator 里，Worker 实际列出的工具里没有它（33）。让一个 Worker 做一件要好几步的事，数它中途用了几次 `notify_router`、是不是拿来报进度、最后的回复还在不在（记回 `prd.md` 第 12 节）。

9b：

8. 带一张图片对 Router 说话，Router 把事情交给一个 Worker，给它的话里带着图片的路径；那个 Worker 说出了只有图里才有的内容（12）。
9. 给一个 Worker 直通一句带图的话，紧接着再直通一句不带图的「按上一张图做」：它先收到带图的那句。
10. 把文件送到设备（包的测试，假的 SessionRunner，不用真实的 claude）：
    - 一个比一块大的文件分块传完，返回设备上的路径；再送同一个文件，没有再传，读字节的函数也没有被调。
    - 空文件：写了一次零长的块，设备上有这个文件。
    - 同一个文件的两次交付同时进行：只传了一遍，两边拿到同一个结果。同一个 ID、名字或内容不一样的两次同时来：后一个被拒绝。
    - 一组里一个文件失败：整组失败，错误里写着是哪一个；一组里重名、名字或 ID 不是一段合法的路径、一段超过 240 字节：一块都没传就被拒绝。
    - 设备不在线：一条命令都没发，错误是等一等就好的那一种。
    - 带附件的话传到一半 Server 重启：重启后接着传，已经在设备上的没有重传；这句话最后恰好送出一次，它后面的话在它之后。
    - 文件明确送不过去：这句话没有送给 Agent，Thread 上有一条说明，它后面的话送出去了。

第 1、4、6、7 条里看模型表现的那几句和第 8 期一样对待：最多改三轮文字，改不动的记成机制问题交给用户。

**直通和打断这一批**（2026-12-11；上面第 3、4、9 条由这里的几条替代，括号里是 `prd.md` 第 10 节的编号）。第 11 到 18 条是包和 Server 的自动测试，第 19 条是实机走查（[实机走查](#实机走查直通和打断这一批)的 Y1 到 Y5，`pnpm stack` 加试验台加真实的 Sonnet）。

11. `@名字`（11）：
    - 话原样送进那个 Worker 的会话，一个字不变。Thread 上有这条 `user.message`，`to` 是它、`via` 是 `router`、参考用；Router 没有因此多一次尝试。
    - Worker 的回复照常叫醒 Router，`links` 指回这句话；那个 batch 里带着用户的这句话。
    - 明确给了 `to` 就不看文字的开头；名字后面紧跟标点的、对不上任何 Worker 的，照常给 Router；对上归档的 Worker 被拒绝，什么都没记。
12. 在会话里直接谈（11 的第一小条）：
    - 在一个空着的 Worker 的会话里连说三轮：Router 一次没有被叫醒；之后送给它的 batch、它用 `list`、`read`、`read_status` 读到的 entry、给它拼的简报里都没有这三轮的话和回复，也没有这几条的编号；`read` 这几条的编号答没有这一条。别的会带出编号的地方见「对 Router 隐藏」的表，由 G1a 的泄漏测试守着。
    - 这个 Worker 的 state 是 `waiting_user`，来由是 `conversation`；过了空闲的阈值没有记 `worker_idle`；有没做完的 Task 时过了全局静默的阈值没有记 `quiet`。Router 读 Worker 的那一行写着用户在和它直接谈，它在回答用户（`working`）时也写着。
    - 正在做 Router 派的活时在会话里插一句：那个回合照常叫醒 Router，batch 里那一段写明用户也直接对它说过话，没有那句话的内容，`links` 里不列它。
    - 回合的输入说不清归谁（`unattributed`）、一条都没列、出错、撞额度的回合：照原来的规则。只由会话里的话引起而被打断的回合：不送给 Router。
    - 有替它问的 `open` 的 Question 时在会话里说话：这几个 Question 是 `cancelled`、`cancelled_by` 是 `system`，Thread 上一条参考用的记录列着它们；和回答抢同一组时只有一个成。`@名字` 时没有取消。
    - 会话里说的话没送到（`input_failed`、`input_unknown`）：记一条只给用户看的记录，Router 没有被叫醒。
13. 交回（11 的第二小条）：
    - 用户在和它直接谈时交回：Worker 收到那段固定的话，`origin` 是 `coordinator_handback`；Thread 上一条参考用的记录；它的回复是要回应的 `worker.turn_end`，叫醒 Router，`links` 指回交回的记录。之后它不再是「用户在和它直接谈」，空闲从这个回合结束算起。
    - 不在直接谈时交回、连点两次的第二次：被拒绝（`nothing_to_hand_back`）。Worker 还在回答用户时交回：那个回合成了混着的，照常叫醒 Router。
14. 重新启用（D244）：
    - 对归档的 Worker 说话不带 `reactivate`：被拒绝。带了：它回到 `active`、还是原来那条会话、话送到了，Thread 上多一条参考用的记录，Router 没有被叫醒，下一个 batch 里看得到；它的回合结束照常按上面的规则办。
    - 归档之前交给它的 Task：重新启用之后不在它手上（Task 的 Worker 里没有它，它的简报、空闲和停滞的记录里不列）；之后 Router 再交给它的算。
    - 它原来的会话是死的：换了一条新会话、带着简报，话在简报后面。Router 的 `message_worker` 对归档的 Worker 照旧被拒。
15. 连着失败和换会话（[clocks-and-recovery.md](clocks-and-recovery.md) 里标着「直通那一批」的几句）：
    - 到线的 Worker：用户在它的会话里说一句，它回来了，`fail_streak` 是 0，Router 之后的话不再被拒；`@名字` 和交回同样清零。
    - 用户在 `advisor` 会话里说的话和交回时的总结请求不因用量换会话。Router 派活和 `@名字` 仍检查用量。会话死亡、用户手动要求、缓存过期且超过低阈值对两种来源都生效。新会话那条带简报的输入 `origin` 是 `coordinator_brief`，用户的话原样跟在简报后面，对应的 entry 指到新的输入上。
    - 死会话没送到的话里有用户直通的：新会话的简报后面原样带着它。
    - 它上一轮的记录还在路上、进程已经没了时用户说话：被拒绝（`worker_settling`），Thread 上什么都没有，记录到了之后再说就送到了。
16. 打断（13）：
    - 用户打断一个正在工作的 Worker：命令发了，Thread 上一条参考用的记录；它的回合以被打断结束，记成参考用的，Router 没有被叫醒。收下了输入、第一条 assistant 消息之前打断同样。
    - 只剩后台任务、没在工作：用户的被拒绝（`worker_not_working`，写明哪一种），不留记录；Router 的 `interrupt_worker` 记成被拒绝的调用，重送 batch 时不在「已经做了的调用」里。
    - 先打断再发话（用户的和 Router 的各一遍）：话在打断之后的回合里。打断时那个回合抢先正常结束：照常叫醒 Router。
    - 打断之后回合的记录还扣着时马上发话：话送出去了，没有被拒绝；`advisor` 的会话没有在这时换。
17. 接口：三个接口（`messages` 的 `to`、`via`、`reactivate`，`interrupt`，`hand-back`）各一条成功的，表里每种拒绝各一条；全貌里 Worker 的 `directTalk`、`interruptible` 和 state 的 `waitingFor`；`ended` 的 Coordinator 都被拒绝。
18. 给 Router 的文字做逐字快照：四种新的系统记录、混着的回合多的那一句、`interrupt_worker` 的说明和两种拒绝、Router 读 Worker 时「用户在和它直接谈」的那一句、交回的那段话。
19. 实机走查 Y1 到 Y5 各通过一次，证据照 `kb/docs/verification-steps.md` 的写法留。其中看模型表现的两句（Router 要一个正在工作的 Worker 换方向时先打断、拿到结果再发话；Router 对用户在直接谈的 Worker 不发话、不归档）最多改三轮文字，改不动的记成机制问题交给用户。

## Tech Design

### 现状

- 第 5、6 期的包：`say` 只有文字、只给 Router；工具表里没有提问、打断、改默认；Worker 的 state 没有 `waiting_user`；`create` 拒绝 `in-project`；`stray` 的回合只记一条回复。`features` 存着但没有哪个功能读它。包的 `close()` 只管「看一眼」和事件。
- 会话包（第 3、4 期）：
  - `send(tx, sessionId, text, { origin })` 返回这条输入的 item ID，是一个整数，只在这条会话里引用。先打断再送输入时，输入在打断之后到。
  - `interrupt(tx, sessionId)` 只打断回合，返回它做了什么：`turn`（有回合可打断，命令发了）、`background_only`（只剩后台任务，没发命令）、`idle`、`not_running`（没在工作、还在启动或已经结束，没发命令）。claude 收下输入到第一条 assistant 消息之间也算有回合。`get` 的 `interruptible` 是同一个条件。
  - `stop(tx, sessionId)` 记下调用那一刻最后一条输入的先后（`stop_after`）。会话结束时，它之前还排着的输入记成失败，列在 `ended` 事件的 `failed` 上；它之后才送来的输入留着（事件的 `queued`），等结束事件到了带着会话回来。事件上另有 `stopRequested`：是不是使用者要它停的，不管原生的原因是什么。对已经结束的会话调 `stop`：排着的输入记成失败、各报一条 `input_failed`，排着的恢复、额度的计划、等设备的记录都清掉。
  - `blocked(sessionId)` 读得出这条会话的设备现在够不够得着：`claude_halted`、`device_offline`，或者没有；还没有会话时用 `deviceBlocked(deviceId, agent)`。够不着时启动命令和输入留着，够得着了自己发。Claude 的暂停只是这一道门，没有「要人批准」，也没有要使用者调的「恢复」。
  - 事件上带着发生时的事实（哪些输入还排着、哪些交出去了），晚交付也不变。回合结束的事件上列着这个回合处理了哪几条输入；Codex 的是推断的，说不清时不列。
  - 读：`get`、`input(sessionId, itemId)`、`currentTurn(sessionId)`；`items(sessionId, { after, upToTurn, detail })` 按 item 的 ID 分页，每条 item 上有它属于第几个回合（`turn`）；`item(sessionId, itemId)` 带 `detail`。`onChange` 报哪条会话新建、改了哪些 item。
  - 还没有把文件送到设备的函数：9b 加。
- **附件现有的做法**（Issue 的）：
  - 上传：`POST /api/attachments`，请求体是原始的字节，名字和宽高在 query 里；进暂存表 `attachment_uploads`（按上传的人，24 小时过期，有个数和总量的上限；过期的行是下一次上传时顺手删的），返回 `upl_…`。这一步不带 Issue，可以直接用。
  - 名字和占位符的规则在 `@vibench/connection/attachments`：单个最大 16 MiB，占位符是 `![[名字]]`，名字最长 120 个字符、240 个 UTF-8 字节（给设备上的 `.part` 后缀留出地方）。
  - 保存 Issue 时把暂存的绑到 Issue 上（`apps/server/src/domain/attachments.ts` 的 `bindAttachments`）：重复的 ID、重名都当场拒绝，回 409 `attachments_invalid`。字节进 `files` 表，这张表的 `issueId` 不能空。
  - 把占位符换成路径：`packages/prompts/src/blocks/attachments.ts` 的 `composePrompt`，没被提到的附件列在后面。它**没有从包的入口导出**（`src/index.ts` 只导出了 `Delivered` 这个类型），`packages/prompts/AGENTS.md` 不许包外直接引用 `src/blocks/`。
  - 送到设备：协议的 `attachment.stat`、`attachment.write`，落在设备的 `<附件根目录>/<第一段>/<第二段>/<名字>`，前两段在协议里叫 `issueId`、`itemId`，只当成路径的两段校验：三段各自是 1 到 255 个字符、不是 `.` 和 `..`、不含斜杠和 NUL（`packages/protocol/src/commands.ts`）。Dispatcher 先写 `<名字>.part`，续写时偏移对不上报 `invalid_command`，最后一块时核对大小和 hash（`apps/dispatcher/src/commands/attachments.ts`）。
  - 送的做法在 `apps/server/src/domain/attachment-delivery.ts`：先 `stat` 比大小和 hash，一样就不传；不一样从头分块写；同一个文件的并发交付共用一个进行中的结果。它取字节的那一半是按 Issue 写的，另有一条「源文件只在原设备、没有字节」的分支；那条分支里判离线用的错误码写成了 `device_offline`，网关实际报的是 `dispatcher_offline`（`apps/server/src/gateway/gateway.ts`），这个错不要带过来。
  - `@vibench/prompts` 的 `Delivered` 是 `{ itemId, name, mime, size, path, native }`；`native` 表示这张图片会作为原生图片随消息发出，占位符会换成图片的编号而不是路径。
- 给界面的接口在第 7 期是六个，都字面写在 `app.ts`；`POST …/messages` 的 schema 要求 `text` 不是空白。
- Server 的库是 WAL 模式（`apps/server/src/db/client.ts`）；stack 的 `server kill`、`server start` 只管进程。

**直通和打断这一批开工时的现状**（2026-12-11，10b 做完之后对着代码。上面几条是写原 spec 时的样子，和下表冲突的以下表为准）

| 这一批要的 | 今天 | 缺什么 |
|---|---|---|
| 对 Worker 说话 | `commands.ts` 的 `say(id, text, { attachments?, tx? })` 只给 Router，返回 entry 的 `seq`；`POST …/messages` 只收 `text`、`attachments` | `to`、`via`、`reactivate`，`@名字` 的判断（G1a、G3、G5） |
| 给 Worker 送输入 | 唯一入口 `workers/sessions.ts` 的 `sendToWorker(ctx, tx, id, name, text, { origin?, seq? })`：先替还没到的事件计入已经在副本上看到的死亡和出错退出，回合没到齐就拒绝这一次（`worker_settling`），到线拒绝（`worker_failing`），要换会话就换（`workers/switch.ts`），否则 `sessions.send`。调它的只有 `workers/registry.ts` 的 `deliver`（`open_worker`、`message_worker`） | 用户的话经它（G1a）；人的动作清零（G1b） |
| entry 上记发给谁 | `crd_entries.to` 有，用户的话今天都是 `router`；`input_session`、`input_id` 记它变成了哪条会话的哪条输入（换会话时改指）；没有 `via` | `via` 记在 `user.message` 的内容里，不加列（G1a） |
| 回合结束记成 entry | `workers/events.ts` 的 `turnRecord`：`completed` 是要回应、出错和要人管的额度是要处理、其余参考；`links` 是 `inputLinks` 按 `input_session`、`input_id` 查到的 entry | 只由会话里的话引起的不送；混着的不列那句话（G1a） |
| Router 读 entry | `tools/router-tools.ts` 的 `list entries`、`read #n` 和 `components/status.ts` 的 `statusView`（`read_status` 的最近几条）只跳过 `worker.call`；`composer/brief.ts` 的 `forRouter` 已经不带 `expects` 是空的用户的话和回合 | `list`、`read` 跳过直接谈的，另外几处见「对 Router 隐藏」的表（G1a） |
| Worker 的 state | `reads.ts` 的 `workerDetails`：`workers/state.ts` 的 `workerState` 读副本，再加「替它问着 Question 的是 `waiting_user`」；`waitingFor` 只有 `question` | `conversation`、`directTalk`（G1a）；`interruptible`（G4） |
| 空闲和全局静默 | `clocks/idle.ts` 只看 state 是 `idle` 的；`clocks/quiet.ts` 的 `ballOf` 把 `waiting_user` 算成有人拿着球 | 不用改，直接谈的 Worker 的 state 变成 `waiting_user` 就接上了；补测试（G1a） |
| Question 由程序取消 | `crd_questions.cancelled_by` 已有 `system` 这个取值，`components/questions.ts` 的 `cancelQuestion` 写死 `router` | 收谁取消的（G1a） |
| 归档 | `workers/registry.ts` 的 `archiveWorker`：停会话，`store.ts` 的 `archiveRegistration` 把 Worker 标成 `archived`、现在那条会话记上 `ended_at`。会话的事件之后不处理（`isCurrent` 是假），回合数照记（`markTurnSeen`） | `reactivate`（G3） |
| 谁在做一个 Task | `components/tasks.ts` 的 `taskWorkers` 按 assignment 加 Worker 是 `active` 现算，`assignedWorkerTasks` 按名字 | 重新启用之前的 assignment 不算（G3 的 `tasks_after`） |
| 打断 | 会话包（和它的代理）有 `interrupt(tx, sessionId)`，返回 `turn`、`background_only`、`idle`、`not_running`；`get()` 的 `interruptible` 是同一个判断。Coordinator 没有调它的地方；Worker 的会话不写打断的标记 item，被打断的回合在时间线上是 `outcome` 为 `interrupted` 的回合结束 | Router 的工具、用户的命令（G4） |
| 换会话时带上没送到的话 | `workers/switch.ts` 的 `keptWords`：死会话清单里的输入，`origin` 不是第一条输入和简报的都原样带（用户的话没有 `origin`，已经走得通）；上一次的简报丢了时，跟在它后面的话由 `followed` 重拼，只认 Router 的两种调用 | `followed` 认用户的话和交回（G1b、G2） |
| 给界面的接口 | `apps/server/src/http/app.ts`：`/workers/:name/` 下只有 `items`（读）和 `switch-session`；全貌里 Worker 分登记和观测两半（`coordinator-views.ts` 的 `workerView`、`workerObservation`）。API 97，协议 29 | 两个接口、三个请求字段、几个响应字段，API 98（G5） |
| 界面 | Worker 的会话只读，没有输入框；Router 的输入框不认 `@`；Thread 把不认识的系统记录原样写名字，`expects` 是空的 `worker.turn_end` 会画成字面的「worker.turn_end」；会话头部已经有手上 Task 的小条（不能点，note 只在悬停时有） | [web.md](web.md)「直通和打断这一批的界面」（G7、G8） |
| 试验台 | `apps/e2e/src/coordinator-bench.ts`：`say` 只给 Router；`worker` 能读一个 Worker 现在那条会话的 item | `say --to`、`interrupt`、`hand-back`（G6） |

### 方案

都在 Coordinator 的包里加；会话包加一个把文件送到设备的函数（9b）；Server 只加接口和存字节的一张表。

**Question**

- 数据在新表 `crd_questions`。`ask_user` 是 Router 的工具，算有副作用的调用（不然提了 `Q1` 之后这个 batch 重试，会再提一遍）。校验：
  - 问题和影响不能是空白。
  - `options` 至少两个，每个有名字、可以有一句说明；名字不能是空白，不重复。
  - 建议的那个（`recommend`）必须给，是 `options` 里的一个名字（`prd.md` 5.5：答题卡必须有建议）。
  - 替谁问的（`for_worker`）可以不给；给了必须是这个 Coordinator 里一个 `active` 的 Worker。
  - 返回 `Q4`。
  - 同一个事务里记一条通知的意图（见下）。
- `ask_user` 的说明里写明问题的写法（D297，2026-12-03）：`question` 写成一行、以问号结尾，它单独出现在「等你回答」条和推送通知里；不答会怎样写进 `impact`；各选项的取舍写在各自的说明里；细节不用重写，答题卡会带出那个 Worker 的回复。不校验长度：走查里还常出现一整段，再加上限，拒绝时写明下一步（D280）。验收标准 1 里记一下两个问题有没有写成一行。
- `cancel_question`：只对 `open` 的。原因不能是空白。算有副作用的调用。对一个已经不是 `open` 的调它：被拒绝，和别的被拒绝的调用一样留一条记录（K17）。
- 回答是给 host 的命令 `answerQuestion(coordinatorId, 第几个, { option?, text? }, 谁答的)`，一个事务里：
  - Question 是 `open`，否则拒绝。
  - `text` 全是空白当成没给；`option` 和 `text` 至少给一样。`option` 给了就要是它的 options 之一。
  - 记上回答，`text` 原样存、不裁首尾的空白；`status` 改成 `answered`。
  - 记一条 `user.answer`（要回应，指向这个 Question），内容是 option 的名字和原样的 `text`；登记「看一眼」。
- 回答和取消抢同一条：两个都是「查是 `open`、再改」的事务，数据库的事务是一个接一个的，后到的那个看到的已经不是 `open`。结果恰好一条：要么一条 `user.answer`，要么一条成功的取消。
- Thread 上和它有关的 entry 都指向它的 ID（`foundation/08`）：提它的 `router.call`、取消它的 `router.call`、回答它的 `user.answer`；程序取消的是一条 `system.event`（见「在会话里直接谈」）。
- 短 ID 的解析加上 `Q<n>`：`record_decision`、`open_flag` 等的 `links` 里可以写，存在才收。`read_status` 加上 `open` 的 Question（Router 和 Worker 读到的都有）；Router 的 `list` 加 `questions`（全部，每条一行带 `status`），`read` 加 `Q4`。
- `archive_worker` 的返回里列出替这个 Worker 问的、还 `open` 的 Question，和没做完的 Task 一样提醒 Router 处理；程序不自动取消。
- **`waiting_user`**：Worker 的 state 那张表在 `working` 和 `idle` 之间加一行：有替它问的 `open` 的 Question。进入的时间是最早那个 `open` 的 Question 的时间和 `idle` 那一行的进入时间（第 6 期的四级回退，会话没有安静下来的时间时也取得到）里晚的那个。第二种来由（用户在和它直接谈）见「在会话里直接谈」。
- Coordinator `ended` 时 Question 不动：还是 `open`，回答被拒绝（`coordinator_ended`）；reopen 之后照常。第 11 期首页的「等你回答」要按 Coordinator 是 `open` 过滤。

**通知的意图**（三期共用，从 9a 开始落库）。包不调 host 去发通知，host interface 里没有 `notify`：要通知用户的事，在它发生的那个事务里往 `crd_notices` 写一行，事务回滚了它跟着没有。

- `src/notices.ts` 的 `record(tx, { event, ref, occurrence, payload })`。（Coordinator、`event`、`ref`、`occurrence`）唯一，同一件事写不进第二行。
- 这一期只有一处：`ask_user` 记一条 `event` 是 `question` 的，`ref` 是这个 Question 的 ID（`Q4`），`occurrence` 是 1，`payload` 里是问题的文字、替谁问的、提它的那条 entry 的 `seq`。
- 这一期没有人投递它：第 10 期在 Question 等久了、Router 停下而程序放弃时接着往里写，第 11 期加投递用的列和投递。

**直通**（2026-12-11 重写）

- `commands.ts` 的 `say(ctx, id, text, { to?, via?, reactivate?, attachments?, tx? })`，返回还是 entry 的 `seq`。发给了谁读这条 entry 的 `to`（Server 的响应里本来就带着这条 entry）。
- 发给谁（`control/address.ts` 的 `addressee(tx, id, text, to)`。判断只在这一处，界面和试验台不各写一遍）：
  - `to` 给了：必须是这个 Coordinator 登记过的 Worker，不存在就拒绝（`worker_not_found`）。给了就不再看文字的开头。
  - `to` 没给：文字以 `@` 加一个合法的名字（`workers/registry.ts` 的 `validName` 那一套）开头、后面是空白或者结束，而且这个名字是这个 Coordinator 的一个 Worker，就是给它的。名字后面紧跟标点的（`@search-api：看一下`）、名字对不上的，照常给 Router。
  - `via`：`'session'` 表示在那个 Worker 的会话里说的，只在明确给了 `to` 时收（没给 `to` 而带了 `via` 或 `reactivate` 是参数错误，`say` 自己拒绝（`invalid_message`），不只靠 Server 的 `schemas.ts`）；别的都是 `'router'`。
- 对上的 Worker 归档了：`to` 明确给了、带着 `reactivate: true` 的走「重新启用」，别的都拒绝（`worker_archived`）。Worker 没归档而带了 `reactivate`：当它没带。
- API 101 起，Worker 接受和 Router 相同的附件。带附件或排在同一 Worker 待送输入之后的直通，走下文「附件」的持久化投递。
- 给 Worker 的，一个事务里：
  1. `via` 是 `session`：先算 `opens`（这一刻 `directTalk` 是不是假。要在重新启用之前算：归档的 Worker `directTalk` 一定是假，所以重新启用之后的第一句一定带 `opens`；放到后面算，直接谈到一半被归档的会读到归档前的那句话、漏掉这一行）。然后取消替它问的 `open` 的 Question（见「在会话里直接谈」）。
  2. 记一条 `user.message`，`to` 是它，内容是原样的文字。`via` 是 `session` 时内容里带 `via: 'session'`（不写就是 `router`，写了不改），`expects` 留空；是 `router` 的参考用（`expects` 是 `info`）。会话里说的话如果是一段直接谈的第一句（第 1 步算的），内容里另带 `opens: true`：界面只在这一句的位置画一行「开始直接谈」，这是发生时的事实（K20），之后不改、也没有别处读它。
  3. 经 `sendToWorker(ctx, tx, id, name, text, { seq, human: true })` 送（`seq` 是这条 entry 的，换会话时靠它改指；`human` 在 G1b 加，G1a 先不传）：文字原样，不带 `origin`（这是用户自己说的话）。返回的会话 ID 和输入 ID 用 `recordWorkerInput` 记在这条 entry 上。
  4. 入口拒绝了（`worker_settling`）：`say` 抛出这个拒绝，整个事务回滚，Thread 上什么都没有。入口的另一种拒绝 `worker_failing` 在 G1b 之后人的话走不到，类型上那一支留着、走到了抛普通的错误，不是给用户的拒绝（G1a 到 G1b 之间到线的 Worker 会走到，这期间还没有接口用它）。`settling_refused` 的记号是给 Router 的调用留的（它的拒绝是提交了的，记录到了之后要告诉它哪一次被拒过），人的话不记：`sendToWorker` 里写成 `!human` 才记，不靠事务回滚顺带抹掉。
- 不登记叫醒：参考用的和 `expects` 空的 entry 都不触发 batch。
- **`sendToWorker` 的 `human`**（D281 的清零，10a 留的接点）。`direct` 表示会话内发话或交回，`addressed` 表示在 Router 栏点名。两者都照常把副本上已经看到、事件还没到的死亡和出错退出计进去并做上记号（`markDeathCounted`、`markExitCounted`），**然后**把 `fail_streak` 清零（`resetFailStreak`），不再因为到线拒绝。先计再清，晚到的事件看到记号不会在清零之后再计一次。回合没到齐照样拒绝这一次；会话是死的、`advisor` 该换的照样换（`switchForInput`）；同一个 `inputFailStreak`。用它的是 `say`（两种 `via`）、交回、重新启用。
  - `@名字` 和交回也清零是这次定的：D281 的原话只说了「在它的会话里说话」，可它们同样是人点名要它接着做，拒绝它等于让用户换个地方再说一遍。
  - 全貌里的 `nextInputSwitch` 预测 Router 派活或 `@名字`，直聊和交回忽略 `tokens`。到线的 Worker 页面上的提示多一句人怎么让它重新开始，见 [web.md](web.md)。
- **换会话时带上的话**（`workers/switch.ts`）。死会话没送到的输入由 `keptWords` 原样带，用户的话没有 `origin`，今天已经走得通。要补一处：上一次的简报整条没送到时，跟在它后面的话由 `followed` 按 entry 重拼，今天只认 Router 的两种调用，加上 `user.message`（原样的文字）。新会话那条带简报的输入 `origin` 是 `coordinator_brief`，entry 改指到它上面，回合结束照样指得回来。
- **回合结束指回**：`workers/events.ts` 的 `inputLinks` 按 `input_session`、`input_id` 找 entry，用户的话和 Router 的调用一样。claude 的 Worker 这张清单是 harness 给的，回合中送的也准；Codex 的是推断的，说不清时事件标着 `unattributed`，回复不指回任何一句话。
- 会话这时发不出命令（设备不在线、Claude 被暂停）：输入由会话包留着，够得着了自己发；Worker 的 state 是 `waiting_system`、写着在等什么。命令的返回里不带「什么挡着」，界面和试验台读全貌。
- Coordinator 是 `ended`：`requireState` 拒绝（`coordinator_ended`），和给 Router 的话一样。

**在会话里直接谈**（D246、D248；2026-12-11 重写）

- 两个判断各只有一处，都只读 Thread，放在新的 `src/entries.ts`（`src/` 顶层的文件哪一层都能引用；放进 `control/` 的话 `workers/`、`components/` 引用它会被 `test/boundaries.test.ts` 拦下）：
  - `saidInSession(entry)`：是 `user.message`，而且内容里 `via` 是 `session`。
  - `hiddenFromRouter`（一个 SQL 条件，加一个对单条 entry 的函数）：`expects` 是空的 `user.message`、`worker.turn_end`，以及 `expects` 是空的 `input_failed`、`input_unknown` 系统记录。前两种在直通实现之前都没有 `expects` 空的（用户的话是要回应，回合结束最少是参考用），条件不会误伤现有的数据。
- **回合结束**（`workers/events.ts` 的 `turnRecord`）加一条判断，只对 `completed` 和 `interrupted` 的回合：事件的 `inputs` 至少列着一条、没有标 `unattributed`、每一条都由 `inputLinks` 指得回 entry、而且全是 `saidInSession` 的，这条 `worker.turn_end` 的 `expects` 留空，不登记叫醒。有一条指不回、有一条不是这种话、标着 `unattributed`、一条都没列：照原来的规则。`error`、`usage_limit` 的回合照原来的规则（Router 要知道它出了事）。
  - 判断只看事件自己带的清单和 Thread，不读副本：事件交到时副本可能已经是下一个回合的样子。
  - 换过会话的也成立：用户的话的 entry 被改指到新会话那条带简报的输入上，那个回合的清单列的是它。
- **混着的回合**照常送。`worker.turn_end` 的内容里记 `userTalked: true`；`links` 里不列会话里说的那几句；batch 里那一段多一句固定的话（`@vibench/prompts`），写明这个回合里用户也在它的会话里直接对它说过话、内容不在这里。
- **对 Router 隐藏**。原则一句话：对 Router 和 Worker 的工具来说，隐藏的 entry 不存在，它的编号不出现在任何给它们看的文字里。给 host 的读取照常给，界面要用；给这个 Worker 自己拼的简报（`workerBrief`）照常带，那是它自己的对话。会把 Thread 上的内容或编号给 Router 的入口逐个对过（`packages/coordinator/src` 里读 `crd_entries` 的每一处），全在这张表里，G1a 照着做，以后加新的读取先对这张表：

  | 入口 | 在哪 | 今天 | 这一批 |
  |---|---|---|---|
  | 送给 Router 的 batch | `control/thread.ts` 的 `pendingForRouter` | `expects` 空的不取 | 不改 |
  | Router 的简报 | `composer/brief.ts` 的 `forRouter` | `expects` 空的用户的话和回合不带 | 不改 |
  | `list entries`、`read #n` | `tools/router-tools.ts`（`advisor` 用同一对） | 只跳过 `worker.call` | 加 `hiddenFromRouter`；按编号读它时和读一个不存在的编号一样答 |
  | `read_status` 的最近几条 entry（Router 的简报里的 Status 也走它，Worker 的 `read_status` 也是） | `components/status.ts` 的 `statusView` | 只跳过 `worker.call` | 加 `hiddenFromRouter`（先过滤再取 10 条） |
  | 混着的回合那一段的 `links` 和 `inferred` | `workers/events.ts` 的 `turnRecord` | 列着这个回合的每条输入 | 去掉会话里说的 |
  | Worker 会话的系统记录（`start_failed`、`ended`、`recovery_failed`、`waiting`、`input_failed`、`input_unknown`）的 `links` 和内容里列编号的字段 | `workers/events.ts` 的 `systemRecord` | 列着没送到、没确认的输入 | 去掉会话里说的（见下「Worker 会话的系统记录」） |
  | `links` 里写的 `#n`（`record_decision`、`open_flag` 这些） | `components/decisions.ts` 的 `missingIds` | 存在就收 | 隐藏的算不存在 |
  | 标 `done` 时认可它的那条 entry | `components/tasks.ts` 的 `setTaskStatus` | 用户的话、回答、Worker 的回合都收 | 隐藏的照 `invalid_approval` 拒绝 |
  | `read A<n>` 里交它的那个回合（`turnEnd`） | `board.ts` 的 `boardRecord` | 给 `#seq` | 那个回合是隐藏的就给空。Artifact 自己不藏：它是交给用户看的东西，左栏本来就有 |
  | `read <名字>`、`list workers` | `board.ts` 的 `boardRecord`（字段是一个一个挑的）、`packages/prompts/src/coordinator/board.ts` | 不带 entry | 只加「用户在和它直接谈」一句，`board.ts` 要把 `directTalk` 挑进去 |
  | 换会话的记录（`session_switched`） | `workers/switch.ts` | `links` 只有 Worker 的名字；`settlingRefused` 只有 Router 被拒的调用 | 不改 |
  | 时钟的四种记录 | `clocks/` | 不带 entry 的编号。停滞记录通常带当前工具摘要 | 直接谈时省略工具摘要，交回后摘要里仍带私聊附件名时也省略 |
  | 重试时「已经做了的调用」、Question 的出处 | `composer/attempt.ts`、`components/questions.ts` | 只取 `router.call` 和进了 batch 的 entry | 不改 |
  | Task 认可之后又有回合（`staleTaskApprovals`） | `components/tasks.ts` | 给 Router 的是认可的那条 entry，不是后来的回合 | 不改：隐藏的回合照样算「之后又动过」的证据 |
- **用户在和它直接谈**：`workers/direct.ts` 的 `directTalkSince(tx, id, name)` 取最近一次会话内发话的时间：Worker 是 `active`，而且指到它名下各条会话的 entry（`input_session` 是它的会话、`input_id` 不空）里 `seq` 最大的那一条是 `saidInSession` 的。Router 发话（`router.call`）、`@名字`、交回的记录都是新的输入 entry，记下的那一刻它就不成立了。
- **`waiting_user` 的第二种来由**：`reads.ts` 的 `workerDetails` 在现有的「替它问着 Question」之后加一条：state 是 `idle` 而且 `directTalk`，改成 `waiting_user`，`waitingFor` 是 `conversation`。两种都成立写 `question`。`conversation` 从最近一次会话内发话和进入 `idle` 两个时间里较晚的那个算起。`workerDetails` 另外带上 `directTalk`（布尔，`working` 时也给）。
  - 空闲（`clocks/idle.ts`）只看 state 是 `idle` 的，全局静默（`clocks/quiet.ts` 的 `ballOf`）把 `waiting_user` 算成有人拿着球：两处代码不用改，这一步补测试。交回之后它先是 `working`、再是 `idle`，空闲从交回的那个回合结束算起。
  - Router 读 Worker 的一行（`packages/prompts/src/coordinator/board.ts`）：`directTalk` 是真时多一句「用户在和它直接谈」，`list workers`、`read <名字>` 都带。
- **程序取消 Question**：`say` 带 `via: 'session'` 时，同一个事务里把 `for_worker` 是它的 `open` 的 Question 都改成 `cancelled`（`components/questions.ts` 的 `cancelQuestion` 加一个「谁取消的」，这里是 `system`；原因是 `@vibench/prompts` 里一句固定的话）。有取消的才记**一条** `system.event`（`questions_cancelled`：Worker 和这几个 Question 的短 ID，参考用，`links` 指向它们），Router 在下一个 batch 里看到自己提的问题没了。和回答抢同一组时照「回答和取消抢同一条」办。`@名字` 不触发。
- **Worker 会话的系统记录**（`workers/events.ts`）。`inputLinks` 改成返回 entry（编号和是不是 `saidInSession`），在这一个文件里分两种用法，别处不另写：
  - 写给 Router 看的（`links`，和内容里的 `inferred`、`failed`、`handed`、`inHistory`）：一律用去掉会话里说的之后的。
  - 拿「有没有」做判断的：
    - 这个回合是不是只由会话里的话引起：用去掉之前的（上面「回合结束」）。
    - `input_failed`、`input_unknown` 的 `automatic`（这条输入是不是程序自己发的）：用去掉之前的。指回的全是会话里说的话时 `expects` 留空，只给用户看，`links` 是空的；混着别的照原来（要处理）。
    - `ended` 是 `lost`、`halted` 时「有没有没确认的输入」决定记不记这一条、`resendHanded` 要不要 Router 重发：用去掉之后的。只剩用户在会话里说的那句没确认时不记、不叫醒 Router；那句话在它的会话里显示成不确定送到没有，会话自己恢复之后照常处理。
  - 进程没了（`failed`）、恢复不了、启动失败这几种记录照常记、照常叫醒：Router 要知道这个 Worker 出了事，只是不带那几句话的编号。
- Router 的提示词（`packages/prompts/src/coordinator/router.ts`）加 `prd.md` 5.9 里的那一条：对用户在直接谈的 Worker 不发话、不归档，等用户交回。收到直接谈空闲记录时，读取 Worker 状态和 Task，自行决定是否在 Thread 提醒用户、交代后续或让它继续等。

**交回**（D247；2026-12-11 重写）

- 给 host 的命令 `handBack(coordinatorId, name)`，一个事务里：
  - Coordinator 是 `open`，Worker 存在；`directTalk` 是真，否则拒绝（`nothing_to_hand_back`；归档的 Worker 也落在这里）。
  - 记一条 `system.event`（`handed_back`：Worker，参考用）。这一批的四种系统记录都由 `commands.ts` 经 `appendEntry` 写，`workers/` 里的函数只改登记和调会话（它不能引用控制层）。
  - 经 `sendToWorker(…, { origin: 'coordinator_handback', human: true })` 送那段固定的话，返回的会话 ID 和输入 ID 记在这条 `system.event` 上，Worker 的回复靠它指回来。入口拒绝（`worker_settling`）时和 `say` 一样整个回滚。
- 这条输入不是会话里说的话，它引起的回合照原来的规则：`worker.turn_end`，要回应，叫醒 Router。Worker 还在回答用户时交回：这段话在回合中送达，那个回合成了混着的，同样叫醒。连点两次：第二次被拒绝，最近一条输入已经是交回。
- 会话是死的：`sendToWorker` 换一条新会话，简报后面跟着这段话。简报丢了要重拼时，`followed` 认这条 `system.event`，重拼出同一段话。给 Worker 的简报里有用户在它会话里说的话和它的回复（`composer/brief.ts` 的 `workerBrief` 按 `input_session` 取「发给它的话」，用户的话今天就带得上），新会话写得出总结。这条交回的记录自己也在「发给它的话」里：`messageText` 把它写成那段固定的话，不是给 Router 看的那一句。
- 固定的话放在 `@vibench/prompts`（`src/coordinator/worker.ts`），原文在 `foundation/11-main-loop.md`「交回」，照它写，包里有逐字快照。`kb/docs/agent-messages.md`「Coordinator 的 Worker」加这一处和新的 `origin`；`packages/http` 的 `MessageOrigin` 加 `coordinator_handback`（G5）。

**重新启用**（D244；2026-12-11 重写）

- 只有一条路：`say` 明确给了 `to`、对上的 Worker 归档了、带着 `reactivate: true`。`via` 两种都收（界面只在它的会话里给这个入口）。同一个事务里，算完 `opens` 之后、记 `user.message` 之前：
  - `commands.ts` 记一条 `system.event`（`worker_reactivated`：Worker，参考用），Router 在下一个 batch 里看到，不因此被叫醒。
  - 调 `workers/registry.ts` 的 `reactivate(tx, id, name, 这条记录的 seq)` → `store.ts` 的 `reactivateRegistration`：`status` 改回 `active`、清掉 `archived_at`、`tasks_after` 记成这个 `seq`；它最后那条会话的 `ended_at` 清掉、接着用（归档只是停掉了进程，再有输入它会回来，上下文都在），这条会话上的 `settling_refused` 清空（归档前被拒过的调用不该冒到重新启用之后的第一个回合上）。
- 然后照常：`via` 是 `session` 的取消 Question（归档的 Worker 名下可能还留着 `open` 的）、记 `user.message`、经 `sendToWorker` 送。那条会话是死的：入口换一条新会话、带着简报。入口拒绝了（`worker_settling`）：整个回滚，Worker 仍然是归档的。
- **归档之前交给它的 Task 不回来**（`foundation/07`「归档和重新启用」）。今天「谁在做这个 Task」是 `crd_assignments` 加 Worker 是 `active` 现算的，Worker 一改回 `active` 它们会自己回来，所以要 `tasks_after`：`components/tasks.ts` 的 `taskWorkers` 和不带 `batch` 的 `assignedWorkerTasks` 只认 `entry` 比它大的 assignment（空的时候全认）。带 `batch` 回看时，只取截至 `through_entry`、且晚于当时这个 Worker 最近一次重新启用的分配。`staleTaskApprovals` 沿用全部分配（做过的回合是证据，归档了也算）。之后 Router 再把 Task 交给它，是一条新的 assignment，照常算。
- 归档期间它那条会话的事件：回合数照记（`markTurnSeen` 不看是不是现在的会话），别的不处理、不上 Thread。所以重新启用之后「回合到齐了没有」不会卡在归档时停掉的那个回合上。
- Router 的 `message_worker` 对归档的 Worker 照旧被拒（`archived_worker`），`@名字` 对它照旧被拒。

**打断**（2026-12-11 重写）

- 共用的一步在 `workers/registry.ts`：`interruptWorker(host, tx, id, name)`：取现在那条会话（归档的照 `activeWorkerSession` 抛 `archived_worker`），调 `sessions.interrupt(tx, 会话)`，原样返回它的四种结果。
- **Router 的 `interrupt_worker(name)`**（`tools/work-tools.ts`，只给 Router，算有副作用的调用）：
  - `turn`：返回「已经要求打断」。
  - `background_only`：拒绝，写明只剩后台任务在跑、没有可打断的回合，要停下它只有归档。
  - `idle`、`not_running`：拒绝，写明它当时没在工作（还在启动或恢复途中的也是这一种：命令没有发，排着的话启动之后照常送到）。
  - 两种拒绝都是提交了的拒绝（`committedRefusal`，和 `message_worker` 被拒一样）：照常记一条被拒绝的 `router.call`。被拒绝的调用本来就不进重试时的「已经做了的调用」（`composer/attempt.ts` 的 `doneCalls` 只取没被拒绝的），所以不给工具表加 `noop`。文字在 `packages/prompts/src/coordinator/refusals.ts`。
- **用户的**：`commands.ts` 的 `interruptWorker(ctx, id, name)`，一个事务里：Coordinator 是 `open`；调上面那一步；`turn` 才记一条 `system.event`（`interrupt_requested`：Worker，参考用）；别的结果拒绝（`worker_not_working`，`message` 里写明是只剩后台任务还是没在工作），不留记录。归档的 Worker 也是这个拒绝。
- 记的是「要求打断」，不是结果。那个回合怎么结束由它的 `turn_ended` 说：`interrupted` 的是参考用的（只由会话里的话引起的不送）；抢在打断前面正常结束的是 `completed`，照常叫醒 Router。打断不算失败，不动 `fail_streak`。
- 界面给不给打断的入口看 `interruptible`：`workerDetails` 带上现在那条会话的 `sessions.get()` 的 `interruptible`（归档的、没有会话的是假）。它和 `interrupt()` 是会话包里同一个判断。
- 先打断再发话的先后由会话包保证（代理按会话一条一条发命令，设备按先后执行，两个 Agent 的驱动都把新输入挡在打断之后）。前提是两次调用按先后到 Server：`interrupt_worker` 的说明里写明先调它、拿到结果再调 `message_worker`，不要在同一步里一起调。Router 的提示词里写什么时候用：要一个正在工作的 Worker 停下手上的事换个方向；停滞的提醒（10b）之后它判断是卡住了。
- 打断之后马上发话：那个回合在副本上已经结束、记录还在路上时，会话是活的，`sendToWorker` 不拒绝（拒绝只在「副本上看到进程没了、而回合没到齐」时），话照送；`advisor` 该换会话的这时不换（`switchForInput` 要回合到齐），等下一条输入。

**读副本的地方用哪个判断**

Coordinator 读到的会话状态是设备的副本，副本比事件先到：回合在副本上结束之后，`turn_ended` 最多晚几秒（设备要先查完 git），它前面的事件没交完时后面的也等着。10a 在这上面返工过几轮（`tmp/2026-12-11-coordinator/summaries/crd-10a-diag.md`）。打断之后马上发话、Worker 刚回完用户就交回，都正好落在这个窗口里，所以这一批每个要下的结论读什么写死在这里，实现时不另找依据：

| 要下的结论 | 读什么 | 不读什么，为什么 |
|---|---|---|
| 一个回合是不是只由会话里的话引起的 | 它的 `turn_ended` 事件带的 `inputs` 清单，加 Thread 上这几条输入的 entry | 不读副本。事件交到时副本可能已经在下一个回合里 |
| 用户在不在和它直接谈、能不能交回 | Thread：指到它名下的输入 entry 里最近的一条 | 不读副本，也不等回合的记录。话一记下就成立，交回一记下就不成立，和 Worker 回没回、记录到没到无关 |
| state 是不是 `waiting_user`（`conversation`） | 上一条，加副本算出的 state 是 `idle` | 副本说回合结束了就算，不等记录：这时它确实在等用户 |
| 空闲的提醒、全局静默 | 10b 的判断不变（state 是 `idle` 而且 `replyInFlight` 是假；`ballOf`） | 直接谈的 Worker 的 state 不是 `idle`，两处自己跳过，不加分支 |
| 给不给打断的入口、打断发不发命令 | 会话包的 `interruptible` 和 `interrupt()` 的返回（副本加还没处理的命令） | 只用来决定发不发命令、拒不拒绝。副本说在工作而设备上回合刚结束：命令发了、设备上没有可打断的，Thread 上那条「要求打断」照留 |
| 被打断的回合记成什么 | 它的 `turn_ended` 的 `outcome` | 不从「发过打断」推：抢先结束的是 `completed` |
| 用户的话送不送、换不换会话、算不算一次失败 | `sendToWorker` 现有的那一套，和 Router 发话是同一个 | 不为用户另写一套，不加「先收下、等记录到了再送」的状态（10a 走过这条路，删掉了） |
| 连着失败的次数清零（D281） | 先把副本上看到的死亡和出错退出计上、做记号，再清零 | 不直接清：晚到的事件会在清零之后再计一次 |
| 重新启用之后回合到齐了没有 | `turns_seen`（归档期间照记）对副本的回合数 | 不另记「归档时到第几个回合」 |
| `opens`（是不是一段直接谈的第一句） | Thread，在重新启用改登记之前读 | 不在改回 `active` 之后读：会读到归档前的那句话 |

**不改协议和会话包**

这一批只动 Coordinator 的包、`@vibench/prompts`、Server 的接口、`packages/http`、`packages/connection` 的 `API_VERSION`、试验台和 Web。协议（`PROTOCOL_VERSION` 29）和会话包不用改，逐项对过：

- 打断：会话包和它的代理已经有 `interrupt(tx, sessionId)` 和 `get()` 的 `interruptible`，协议已经有打断的命令（Issue 的会话在用）。协议的打断不带回合号，设备离线时排着的打断有一个窄的窗口会落到后一个回合上（「风险与待定」）；不为它改协议。Coordinator 的会话不写打断的标记 item 是现有的行为，界面按回合结束的 `outcome` 画「这一轮被打断了」（今天已经这样画）。
- 先打断再发话的先后：命令按发出的先后在设备上执行，是现有的保证（`kb/docs/verification-steps.md` C5 的「打断之后的输入在后面的回合里」对着真实的 claude 验过）。
- 送输入：`send` 的 `origin` 在协议和会话包里是任意字符串，新的 `coordinator_handback` 只要在 `packages/http` 的 `MessageOrigin` 里加一项。
- 输入归属：`turn_ended` 的 `inputs` 和 `unattributed` 已有。
- 重新启用：对一条停掉的会话再送输入让它回来，是空闲释放之后恢复的同一条路。

G9 的走查如果发现会话包的行为和上面写的不一样，停下来报告，不在这一批里改会话包：改了设备侧对 Server 可见的行为要加协议版本、重发 Dispatcher。

**end 和 reopen**

`end(coordinatorId, 谁)`，一个事务：

1. `status` 改成 `ended`；记一条只给用户看的 `system.event`。
2. Router，按它当时的状态：

   | 当时 | 做什么 | reopen 时 |
   |---|---|---|
   | `idle`（含新建后还没说过话的） | 状态不动 | 登记「看一眼」，有没送的话就照常送 |
   | 有还开着的尝试，Router 是 `processing` 或 `waiting`（等设备，输入留着没发） | 结束这次尝试（没做完，原因是 end，没看到回合结束），状态改成 `stopped`、原因是 end | 重送这个 batch |
   | `stopped`（别的原因，含不确定送到没有的） | 还开着的尝试结束掉；状态不动，原因标上 `final`（10a：程序不再自己试） | 不动，等用户重试；10a 之前 end 掉、没有 `final` 的，这时补标（复审 B5） |
   | `waiting`，等额度（尝试已经结束了） | 不动，到几点还记着 | 不动，等到点（第 10 期）或者用户重试 |

3. 调 `router.stop(tx)`；对每个 `active` 的 Worker 现在的会话调 `sessions.stop(tx, …)`。会话的登记都不动：reopen 之后要接着用同一条。

停一条会话时会话包做的（第 3、4 期）：`stop` 之前还排着没发出去的输入记成失败，列在 `ended` 上；排着的恢复、额度的计划、等设备的记录都清掉，所以 end 之后没有哪个时钟会让它自己回来。已经结束的会话也一样清。Router 那条会话上的额度计划因此没了（连着撞的次数从头数）；Router 自己「等到几点」记在 Coordinator 上，不受影响。

`ended` 之后：

- `say`、回答、打断、重试、改名、换模式都被拒绝（`coordinator_ended`）；再 end 一次也是。
- 工具调用在 `callTool` 第 1 步被拒绝，不留记录。
- 会话包再交来的事件只认领、不记 entry（第 5、6 期已经这样）。一个例外，它不新记 entry：跟着这次停记成失败的输入（`ended` 事件的 `failed`，和对已经结束的会话停时各自的 `input_failed`）里，对得上一条直通的 `user.message` 的（按 `input_item`），把那条 entry 标成 `dropped`、原因是 end。这样 reopen 之后它不会被当成 Worker 听到过的话送给 Router，Thread 上看得出它没有送出。只对还没进 batch 的这样标；已经进了某个 batch 的（Router 已经把它当参考看过了）不改 entry，记一条只给用户看的 `system.event` 指向它，写明这句话没有送到这个 Worker。entry 进了 batch 之后归属不再变，第 11 期重连之后只重读水位之后的那一段靠这一条。
- `tick` 跳过它；附件还在送的话不再送，正在路上的那一次回来时什么都不写（9b）。

`reopen(coordinatorId, 谁)`，一个事务：

1. `status` 必须是 `ended`，否则拒绝（`coordinator_not_ended`）。改回 `open`；记一条只给用户看的 `system.event`。
2. Router 的状态是「`stopped`，原因是 end」的：照第 5 期重试表的最后一行办，新的一次尝试、换一条会话（`replace`），附着 Status 和这个 batch 已经做了的调用。它走的是重试表里面的那个函数，不是给用户的 `retryRouter` 命令：end 结束尝试时记的是没看到回合结束，表的前两行都不成立，所以不会被拒绝，也不会在原来那条会话上重送。
3. 别的状态：登记「看一眼」。
4. 排一次「接着送附件」（9b，提交之后）。

第 10b 步往这个事务里再加三样：记下 `reopened_at`；清掉全局静默的记账；把 `open` 的 Question 的下一次通知时间往后推。这一期不做。

reopen 不看设备此刻够不够得着。设备不在线、Claude 被暂停时，第 2 步的启动命令和输入由会话包留着，过了宽限它报 `waiting`，Router 进 `waiting`，够得着了自己发（第 4、5 期）。

会话按需回来靠会话包现有的规则：结束了的会话再有输入时回来（第 4 期「进程没了之后」）。两处要说明：

- **end 之后马上 reopen 再说话**：这时旧的 `session.stop` 可能还没有结果，会话还记着要停。新的输入排在 `stop_after` 之后，不会被这次停判成失败；结束事件到了，会话带着它回来。第 5、6 期处理 `ended` 事件时只把事件的 `failed` 里的输入当成没送到；`queued` 里的是会带着会话回来的，不动。所以 reopen 之后新建的那次尝试不会被旧的结束事件判成「会话被停掉了」。
- **回不来的**：恢复的启动命令明确失败，会话包交出 `recovery_failed`、`retryable` 是假，留给第 10 期带着简报换一条。

没有做的：reopen 不等旧进程都退出。所以 reopen 之后的几秒里，旧进程迟到的回合结束和工具调用仍然会被当成现在这条会话的：一个 Worker 在 end 之前刚好做完的回合，如果它的事件在 reopen 之后才交到，会照常记下并叫醒 Router；在 end 期间交到的则不记。两种都是真的发生过的事，差别只在这一条回复上不上 Thread（它在 Worker 的 session 里总是看得到的）。写进「风险与待定」。

导出再导入：这一期的检验是停掉 Server、把库文件换成它的一份导出（`VACUUM INTO`）、再启动。全部状态都在库里，所以和重启 Server 是同一条路，只是多证明一次没有东西留在库外面。库是 WAL 模式，换主文件时要把原来的 `-wal`、`-shm` 一起删掉，不然读到的可能还是旧的；导出之后先做一个看得出来的改动（改名），导入之后它应该不在。

**改名和换模式**

2026-12-11 对着代码：`rename` 已经做了（`packages/coordinator/src/commands.ts`，接口是 `PATCH /api/coordinators/:id`）。模式这一半没有做：`commands.ts` 的 `create` 对 `in-project` 抛 `not_supported`，`apps/server/src/domain/coordinators.ts` 建的时候写死 `isolated`，没有 `setRouterMode`；`crd_coordinators.router_mode` 和 `crd_router_sessions.mode` 两列已经有，`router-harness.ts` 的 `openSession` 开会话时已经把 Coordinator 那一刻的设置记到 `mode` 上。下面的 `setRouterMode` 和「`in-project` 的 Router」整节由 [clocks-and-recovery.md](clocks-and-recovery.md) 的 S7 做，接口在 S8a，试验台在 S8b，界面在 S9。

- `rename(coordinatorId, title, 谁)`：一行（不含换行），裁掉首尾空白后不能是空，最长 80 个码点。`title_set_by` 记成 `user`。之后 Router 第一次写 Status 时带的 `title` 不用（第 5 期 `write_status` 已经看 `title_set_by`）；用户改名和 Router 第一次写 Status 谁先到都是这个结果。
- `setRouterMode(coordinatorId, mode, 谁)`：只改 Coordinator 上的设置。已经 `ended` 的拒绝；和现在一样的值什么都不改。
- 一条 Router 的会话用哪种模式，记在 `crd_router_sessions.mode` 上，开的时候定：第一条用 Coordinator 那一刻的设置；程序自己换的那一条（重试、context 占用过阈值）沿用被换掉的那条的；用户手动换的（10a 的 `switchRouterSession`）用 Coordinator 那一刻的设置。今天 `openSession` 一律取 Coordinator 的设置，S7 改成按这三种。全貌里两样都给：设置的那个（`meta.routerMode`，已有），和现在这条会话实际的那个（`router.session.mode`，S8a 加）。程序自己换、而现在的会话已经被收掉（10a 的 `retire`）时，「被换掉的那条」读 `lastRouterSession`。

**`in-project` 的 Router**

- **启动参数**（`composer/launch.ts` 的 `routerLaunch` 今天只有 `isolated` 的一种：目录是 `host.routerDir` 给的空目录、`ensureCwd`、`builtinTools: 'none'`、`loadSettings: false`）。`in-project` 多一种：目录是 Coordinator 的默认目录（`crd_coordinators.cwd`，不 `ensureCwd`：项目目录不在就是启动失败。`router-harness.ts` 的 `openSession` 今天无条件要 `host.routerDir` 给目录、给不出就失败，`in-project` 不问它）；内置工具只读加 Bash（`builtinTools: 'read_bash'`，和 `advisor` 没有 plan 目录时一样）；加载设置（`loadSettings: true`）；MCP 只有 Coordinator 的，必须连上；整段系统提示词（和 `isolated` 的是同一份，多 `in-project` 的那一段）；不查 git；关着自动送话。这几个启动参数协议里都已经有，不改协议。
- **内置工具的调用记进 Thread**。它们不经 Coordinator 的工具表，只出现在这条会话的 item 里。包在每条 Router 会话上记两样：读到了哪条 item（`items_cursor`，item 的 ID），和已经处理到第几个回合结束（`last_turn`）。`syncRouterItems(tx, 会话, upToTurn)`（放在 `control/router-harness.ts`，会话包只在这个文件里出现）调 `sessions.items(会话, { after: items_cursor, upToTurn, detail: true })`（这几个参数今天都有；内置工具的调用是 `kind` 为 `tool_call` 的 item，带 `name`、`summary`、`turn`）。`items` 一页默认 100 条，要循环翻页读到没有下一页为止：一个回合超过一页时只读第一页的话，后半段的调用漏记，而回合结束一推进 `last_turn`，它们就再也填不上归属，把里面内置工具的调用各记一条 `router.call`，然后把游标推到读到的最后一条：
  - 记什么：工具名、关键的参数（读文件的路径，搜索的模式和路径，命令的文字，过长的截断）、发生的时间、是哪条会话的第几个回合、item 的引用（会话 ID 和 item 的 ID）；不记结果。内容的形状定在 [clocks-and-recovery.md](clocks-and-recovery.md)「数据变动」的「内置工具调用的内容形状」（`builtin: true`，没有 `result`），那里的 S2 先把类型加上，简报、界面和这里用同一个。关键的参数从 item 的 `detail` 里取（`Grep`、`Glob` 的路径不在摘要里）。界面要看结果时拿会话 ID 和 item 的 ID 去取（第 11 期）。
  - 回合号用 item 自己的 `turn`，不调 `currentTurn`：item 入库时会话包就记下了它属于哪个回合，读得再晚也不会错位。
  - 哪些算内置的：这条会话只连着 Coordinator 的 MCP，所以名字不是 MCP 工具（原生名字以 `mcp__` 开头）的工具调用都是。实施时用录下的原生消息核对名字的样子。
  - 游标和 entry 在同一个事务里写，所以不会记两遍。
- **什么时候调**，三处，`upToTurn` 各不相同，保证一次不会读过界：
  - 处理 Router 会话的 `turn_ended` 时（不管它怎么结束的，在记 `router.turn_end` 或别的记录之前，同一个事务）：`upToTurn` 是事件上的回合号。然后把 `last_turn` 改成它。几个回合的事件积压着一起到，每个只读到自己那一回合为止，后一个回合的调用不会记到前一个的收尾里。
  - 会话包的 `onChange` 报这条会话有新 item 时（订阅在 `router-harness.ts` 里做，退订的函数交给 `index.ts` 的 `close()`，回调开头先看包是不是已经关了）：`upToTurn` 是 `last_turn + 1`，就是上一个已经交付的回合之后的那一个。这样回合还在进行时用户就看得到；再往后的回合等前一个的结束交付了再读。`onChange` 可能丢，丢了的由上一条补上。处理完一个 `turn_ended` 之后也照这一条再排一次，下一个回合已经入库的调用不用等到它结束。
  - 这条会话的 `ended`、`recovery_failed` 到的时候：`upToTurn` 是 `last_turn + 1`。进程没了、没有回合结束的那个回合，它最后几次调用靠这一次补上。
- **一次内置调用归在哪次尝试**记在 entry 自己的 `by_batch`、`by_attempt` 上，和 Router 调 Coordinator 工具的那种一样。不同的是它记的时候还不知道：一条输入归哪个回合要到回合结束才定（第 3 期）。所以记的时候是空，之后**只填一次，填了不再改**（第 11 期的重连靠这一条）：
  - 这个回合的 `turn_ended` 对到了一次尝试（不管是回复了还是出错、被打断）：在处理它的那个事务里，把这条会话、这个回合号的内置调用都填成那次尝试。
  - 尝试因为会话没了而结束、它的输入已经交出去了：把这条会话、回合号是 `last_turn + 1` 的内置调用填成它。之后补记进来的同一个回合的调用（上面第三个时机）记的时候就带着。
  - 会话被换掉或收掉（10a 的回合超时、换会话重试、放弃）：先把它读到会话包现在的回合（`currentTurn`；已经结束、事件还没到的回合也读，它们的事件之后不再处理，那几个回合自己开的调用留空），它最后一次尝试的输入已经交出的，会话包明确归给的那一回合（还没有就是正在进行的那一回合）的内置调用填成那次尝试，推断的、归不了的不填；之后它再来的不读（审阅 B4、复审）。
  - 对不到尝试的回合（`stray`）：一直是空，就是不属于任何 batch。上一条「记的时候就带着」只看同一回合里已经填了的内置调用；Coordinator 工具的调用在回合归属定下之前就按开着的尝试记了，不能当依据（审阅 B3）。
  - 回合还在进行时是空。界面要把它们画进「处理中」的那一块，按「是 Router 现在这条会话的、回合号大于 `last_turn`、有还开着的尝试」现算，不写回 entry（怎么画第 11、12 期定）。
- 内置工具的调用不进「已经做了的调用」：那张清单说的是 Coordinator 的写操作。它不表示这些命令没有后果：Bash 不改东西只靠提示词。所以 `in-project` 的会话重送一个 batch 时，清单后面加一句「上一次尝试里可能已经跑过命令，先看现在的状态」，不暗示可以照原样再跑一遍。
- **不是由 batch 引起的回合**：第 5 期的 `stray`。这一期在记它的回复之前同样先 `syncRouterItems`。它进行的时候不送新的 batch：`pump` 的条件加一条，Router 的会话是 `in-project` 的、Router 是 `idle`、而这条会话正在回合里（Router 接口的 `describe()` 的 `inTurn`，10a 的 S6 加的，K18；harness 的实现读会话包 `get` 的 `inTurn`）时，这一眼什么都不做；`stray` 的回合结束时登记「看一眼」。第 10a 步加一个例外：用户要求换 Router 的会话（记着 `router_switch`）时不等这个回合，直接换。这样一个自己开的回合里调的 Coordinator 工具不会碰上一次还开着的尝试，记不到别的 batch 名下，也就不会混进那个 batch 重试时的清单。
  - 判断用的是「在回合里」，不是「在工作」：只剩后台任务在跑时照常送。
  - claude 的回合要到第一条 assistant 消息才算开始，之前的一小段里 batch 可能已经送出去了。这时输入多半并进这个回合，回合结束的事件上列着它，就按正常的回复算；没列着（harness 把它留到了下一个回合），这个回合是 `stray`，batch 的回复在下一个回合，这个回合后半段调的 Coordinator 工具会记在这个 batch 名下。这个窗口留着，写进「风险与待定」。
- **`isolated` 的会话不调 `syncRouterItems`**：它没有内置工具，也不会有自己开的回合。

**`notify_router`**

- 一个开关开没开只有一个函数说了算（`featureOn(coordinator, 名字)`）：`features` 里明确写了的按写的，没写的按默认（开）。第 9 期之前建的 Coordinator `features` 是空的，都按默认。`tools/list` 列不列、`tools/call` 收不收、Worker 第一条输入里提不提这个工具，都用它。
- Worker 的工具，开着时才在工具列表里。参数是一段话，不能是空白。它记的不是 `worker.call`，是一条 `worker.message`：参考用，指向这个 Worker，带着是哪条会话的第几个回合。返回里说 Router 会在下一批看到、让它接着做。关着时调它被拒绝，不产生 `worker.message`。
- batch 里这一种标明：是回合中发的，发的时候那个 Worker 还在工作（batch 送到时它可能已经做完了）。
- 说明里加一句和 Task 的 note 的分工（D293，2026-12-03）：只是做到哪了，用 `add_task_note` 记在手上的 Task 上；这件事 Router 该知道才用它。验收标准 7 数「是不是拿来报进度」时，把 `add_task_note` 的次数一起记下。

**`set_defaults`**

Router 的工具：可选 `role`、`agent`、`model`、`effort`、`reset`。算有副作用的调用。

- 不带 `role` 改的是 `default`（不带 role 的 Worker），不会连带改六个具名 role 的；说明里写明这一点。Router 自己的那一项它改不了。
- 给哪个改哪个，合并之后的那一项过开 Worker 时的同一个校验函数：只改 `effort`，`agent` 和 `model` 留着；换了 `agent` 而没给 `model`，`model` 和 `effort` 按开 Worker 时的规则清掉；合并之后 `advisor` 是 Codex 的被拒绝。
- `reset: true` 把这一项清回内置的默认，不能和另外三个一起给。四个都没给：被拒绝。
- 返回改完之后的那一项。已经开了的 Worker 的快照不变。

**附件**（9b、API 101 的 Worker 直通）

2026-12-11 直通附件沿用现有上传、设备交付和 `renderWithAttachments`。`@名字` 保留在原文里。在会话里说的话、附件名字和路径、该次传输失败的记录，都对 Router 和 `advisor` 隐藏。归档确认和接收附件在同一事务中完成，拒绝时上传仍在暂存区。

每个 Worker 按 Thread `seq` 交付已收下的输入。文件在送时记 `held: attachments`；文件就绪或只有文字、仍需等前一条输入或会话记录时记 `held: worker`。把输入交给会话、记下输入 ID 和解除等待在同一事务完成。Server 重启后从库里续送。Coordinator 结束期间暂停投递，重开后续送仍在 Coordinator 排队的输入。明确传输失败只丢弃这一句；Worker 归档时丢弃尚未交付的输入，重新启用后从用户新发的那句开始。交回也遵守这个顺序。Router 试图向同一 Worker 插入指令时，`message_worker` 回 `worker_input_pending`。下面 12 月 7 日的范围决定保留作交付历史。

> **2026-12-07 范围收窄（用户定，rl-p5-talk）：9b 只做「对 Router 说的话带附件」，直通那一半挪到直通那一批。** 现状：`@名字` 直通和 `flushDirect` 没有实现，`pendingForRouter` 只有最简的一版（`packages/coordinator/src/control/thread.ts`，不认 `held`、`dropped`）；直通、打断那一批停着。
> - **这一批做**：会话包把一组文件放到设备上的函数（第 5 期冻结之前必须进会话包）；三步发送、`held` 是 `attachments` 时挡住后面的话、`pendingForRouter` 加上「留着」和 `dropped` 的那一半；明确送不过去记 `dropped`；Server 重启后接着送；`renderWithAttachments`；`coordinator_files`、`files.put`（和 Artifact 共用）；`POST /messages` 的 `attachments`；Thread 上 `user.message` 的 `attachments`、`held`、`heldDetail`；**Coordinator 页面输入框的上传**（用户定：加）：粘贴、拖入文件和缩略图条，复用 Issue 的 `POST /api/attachments`、`features/attachments/` 的 `use-attachment-draft`、`AttachmentStrip`，样子照 Issue 的输入框，不另出设计（推测 1–2 天）；Thread 上带附件的话和「附件还在送」「没送出」照现有的气泡加附件条显示。原定「拖进输入框是第 12 期的事」作废。名字一律叫 `scope`，填进协议 `attachment.*` 的 `issueId` 只在一处映射（[第 5 期](../2026-12-07-runtime-layering/sessions-on-device.md)「要用户定的」第 1 条）。
> - **挪到直通那一批**：`say` 的 `to` 和 `@名字`、`flushDirect` 和它「停下等附件」的那一支、给 Worker 的留着的话挡住 Router 的 batch、验收标准第 9 条（先带图、后纯文字）、测试表里「给同一个 Worker 先带图后纯文字」那一条。那一批只动 Coordinator 包，第 5 期的冻结挡不住它。下面写到直通、`flushDirect` 的句子，在这一批里按「只有给 Router 的话」读。
> - 理由：会话包里那个必须赶在冻结前加的函数在这一批做掉；直通留给真正做直通的那一批，不拆散它，也不用先画 `@名字` 候选的界面。否决：连直通一起做（多出约半期，推测）；附件整个推后（送文件的函数要等第 5 期之后才能加）。

> **2026-12-08 审阅之后（rl-att-back）**：Neon 的设计审阅（`kb/reviews/2026-12-08-rl-att-rev.md`）之后，这一批和 Artifact 并成一批实现，共用的做法写在 [Artifact](artifacts.md)「审阅之后的修订」，和下面冲突时以那里为准。和 9b 直接有关的几处：
> - Coordinator 的包经 `ctx.files`（`deliverFiles`、`statFile`、`readFile` 这条缝）送文件，`src/control/` 不引用会话包、不碰 `host.sessions`（B1）。读字节的是 host 的 `files.read(coordinatorId, fileId)`（同步，字节在 Server 的库里）。
> - `SessionRunner` 的两个附件方法参数用 `scope`，不引用协议的 `CommandPayload<'attachment.*'>`（I4）。
> - `pendingPredicate` 排除 `dropped`；`tick` 对所有 `open` 的 Coordinator 补送到期的附件，不只看 Router 空闲的；`recover()`、`reopen()` 提交之后各排一次续传（B4）。
> - 实现（2026-12-08）：Web 用的接口写在 [Artifact](artifacts.md)「给 Web 的接口」；`say` 的附件一次最多 20 个，收下时核对上传者（`ownerId`），先送后发，明确送不过去的整句 `dropped`，超时之后第一次明确的失败再试一次。
> - 正在送的记号带一个代次：`end` 清掉这个 Coordinator 的记号，旧的那次回来时代次对不上、什么都不写；不管哪一次回来，写之前都在同一个事务里重查 Coordinator 是 `open`、entry 还是 `held = 'attachments'`、包没有关，所以最后恰好送出一次（审阅第四节第 2 条）。
> - 收下附件时核对 `ownerId`（I4 第 3 条）；`POST /messages` 的响应照旧 `{ rev, entry }`，`held`、`heldDetail` 在 `entry.placement` 上，`attachments` 在 entry 顶层（I3）。
> - `renderWithAttachments` 用在 Router 的 batch 和 `read(#seq)`；`list entries`、`read_status` 里的一行（`entryLine`）对「文字是空的、带附件」写出附件的名字，不留空行（I5）。

字节存在 host，包只存记录（`foundation/08`「附件」）。分两层：会话包管「把一组文件放到一台设备上」，Coordinator 的包管「一句带附件的话什么时候送」。

*会话包的 `deliverFiles(deviceId, scope, files)`*

- `files` 每个有 `id`、`name`、`mime`、`size`、`sha256` 和一个读字节的函数。`scope`、`id`、`name` 各是**一段**路径，直接放进协议的 `issueId`、`itemId`、`name`：不是空的、不是 `.` 和 `..`、不含斜杠和 NUL、不超过 240 个 UTF-8 字节（协议按字符数校验到 255，而设备上要写 `<名字>.part`，文件系统按字节算，所以这里收得更紧，和 `@vibench/connection` 的上限一样）。不合规矩的、一组里有重名或重复 ID 的，一块都不传就拒绝。Coordinator 用自己的 ID 当 `scope`，所以设备上的位置是 `<附件根目录>/<Coordinator ID>/<文件的 ID>/<名字>`。
- 返回每个文件 `{ itemId, name, mime, size, path, native: false }`。这个形状是包自己声明的，不引用 `@vibench/prompts`（总 plan 的 K15）；字段和 `Delivered` 一样。`native` 固定是假：`session.send` 不带原生图片，占位符一律换成路径。
- 做法照 `attachment-delivery.ts`：
  - 先问 `runner.online(deviceId)`，不在线就不发命令，直接是等一等就好的错误。
  - `statAttachment` 比大小和 hash，设备上已经有就不传，读字节的函数也不调（它是惰性的：字节可能是库里很大的一块）。
  - 没有或者不一样：从头分块写（`writeAttachment`，从偏移 0 开始会盖掉上一次没写完的）。空文件也写一次零长的块，不然设备上不会有这个文件。读出来的字节数和声明的 `size` 不一样、读字节的函数出错：明确的错误。最后一块时设备核对 hash。
  - 同一个（设备、`scope`、文件 ID）的并发交付共用一个进行中的结果，不会两边同时写一个文件。共用的前提是同一个 ID 就是同一个文件：后来的那次名字、大小或 hash 和进行中的不一样，被拒绝，不拿别人的结果。
  - 一组里一个失败，整组失败，错误里写明是哪个文件、原来的错误码。已经传完的那几个留在设备上，下一次不会再传。
- 错误分两种，使用者靠它决定重不重试：
  - 等一等就好的，按错误码认：`dispatcher_offline`、`dispatcher_disconnected`、`command_timeout`、`shutting_down`。
  - 明确的：别的全部（设备拒绝写、大小或 hash 对不上、名字不合规矩、读不到字节）。
- 它是异步的，不能在事务里调，不碰任何一条会话，也不过「Claude 被暂停」那道门：暂停时文件照送，送完之后那句话由会话包留着。旧代码里「源文件只在原设备、没有字节」的那条分支不搬：Coordinator 的字节都在 Server 上。
- `Sessions.close()` 之后，还在路上的交付的结果丢掉，不再回给调用方。

*一句带附件的话*，分三步，中间隔着一次送到设备。稳定的东西都在第一步落库，所以哪一步之后 Server 重启都接得上：

1. **收下**（host 的接口里，一个事务）：
   - 先整组查完再动：不超过 20 个；上传的 ID 没有重复；每个都存在、是这个人的、没过期；名字过 `attachmentName` 之后没有重名。有一样不对就回 409 `attachments_invalid`，暂存的一个都不动，用户改了再发。
   - 给每个文件定一个新 ID（`cfl_…`），把字节从暂存表搬进 Server 的新表 `coordinator_files`（宽高一起带过去）、暂存的删掉。
   - 调包的 `say`，把这个事务传进去，附件作为一组记录（ID、名字、类型、大小、sha256、宽高）带着。包记一条 `user.message`，内容是不再改的原文和这几个附件的 ID，把这条 entry 标成「留着」（`held` 是 `attachments`）；附件的记录进 `crd_attachments`，路径是空的。`say` 拒绝了（Coordinator 已经 end、Worker 归档了），整个事务回滚，暂存的还在。
   - 这一次交付用什么认：entry 的 `seq` 加上文件的 ID。它们在这一步就定了，之后每次重试都是同一组，设备上的位置也就是同一个。目标设备是 Coordinator 所在的那一台，创建后不变；Worker 换目录不换设备，所以路径对 Router 和每个 Worker 都能用。
2. **送到设备**（提交之后）：和「看一眼」一样用微任务排，届时从库里读还「留着」的 entry，所以事务回滚了就没有东西可送。对每条调 `sessions.deliverFiles(设备, Coordinator 的 ID, 这几个文件)`，读字节的函数是 host 的 `readFile`。同一条 entry 同时只有一次在送：包在内存里记着哪些正在送，`tick` 和别的触发遇到正在送的跳过。
3. **送出**（回来之后，一个事务）：先看两样，有一样不成立就什么都不写：Coordinator 还是 `open`；这条 entry 还是「留着」。都成立，就把路径记进 `crd_attachments`，去掉「留着」，然后：
   - 给 Router 的：登记「看一眼」。
   - 给 Worker 的：调 `flushDirect`。它把这一条和排在它后面等着的直通按先后送出去；Worker 这期间被归档了的，那几条各自标成 `dropped`。

   Coordinator 这时已经 `ended`：文件已经在设备上了，entry 还是「留着」；reopen 之后再走一遍第 2 步，`stat` 一下就过去。

送不成的两种：

- **等一等就好的**：这条 entry 接着「留着」，在它的 `held_detail` 上记下最近一次的错误码、时间和试了几次，界面和试验台看得到它卡在什么上。`tick` 看到上一次试过了 `attachmentRetryMs`（默认 10 秒）就从第 2 步再来。重复送是安全的：设备上已经有的文件 `stat` 一下就过去了。Server 重启后 `recover()` 把所有还「留着」的从第 2 步接着送。`ended` 的 Coordinator 不送，reopen 时接着。
- **明确送不过去**：这句话不送给 Agent。一个事务里（同样先看 Coordinator 还是 `open`、entry 还「留着」）把 `held` 改成 `dropped`，原因记在 `held_detail` 上；记一条只给用户看的 `system.event`，指向这条 entry，写明哪个文件、什么原因、这句话没有送出；给 Router 的登记「看一眼」，给 Worker 的调 `flushDirect`，让后面的话接着走。用户重发。缺着附件把话送过去，Router 会在没有文件的情况下把事情交出去。
  - 一处例外：上一次是以超时结束的，这一次遇到的明确错误先不算数，记下来再试一次；连着两次都是明确的才判。超时之后设备可能还在写上一次迟到的那一块，新的一次从头写会和它撞上，设备报「偏移对不上」，那不是文件真的送不过去。

**哪些话可以送给 Router**（9a 做出函数，9b 加上「留着」的那一半）。`pendingForRouter(tx, coordinatorId)` 是唯一回答这个问题的地方：

- 按 `seq` 从小到大看还没进 batch、`expects` 有值的 entry。
- 标成 `dropped` 的跳过：它们永远不送。
- 第一条 `held` 为 `attachments` 或 `worker` 的 entry 挡住后面的 batch，即使它是会话内私聊、`expects` 为空。挡住 batch 的条目编号只用于程序判断。
- 返回这一段 entry（可投递的前缀）、里面有没有要回应或要处理的（`wakes`）、挡在后面的那条 entry 的 `seq`（`blockedBy`，没有是空）。

用它的三处：

- `pump`：`wakes` 是假就什么都不做；是真，就从这一段的开头取到条数上限建 batch。所以不会建出空的 batch，一条 `dropped` 的话、一条排在「留着」后面的话都不会让它空转。
- `tick`：只对 `wakes` 是真的 Coordinator 登记「看一眼」。
- 第 10 期的全局静默：「还有该 Router 处理的话」是 `wakes` 是真，或者 `blockedBy` 有值（文件还在送，算系统在忙）。`dropped` 的不算。

带附件的话没送到之前，它后面的话不会先被处理，不管是给 Router 的还是给同一个 Worker 的直通。给 Worker 的留着的话也挡着 Router 的 batch：Router 看到的先后要和 Thread 一样，而一条还没送到 Worker 的直通不该先让 Router 以为 Worker 听到了。设备不在线时 Router 自己的会话也走不了，等的是同一件事。

**送出去的文字**。占位符换成 `[Image: 路径]` 或 `[File: 路径]`，没被提到的列在后面。`@vibench/prompts` 的入口导出 `renderWithAttachments(text, delivered)`（`src/coordinator/artifacts.ts`，里面用包内的 `composePrompt`），Coordinator 的 Composer 调它，不直接引用 `src/blocks/`。entry 的内容不改，还是原文加附件的 ID；路径在 `crd_attachments` 里。四处用换过的文字：给 Router 的 batch、给 Worker 的输入、Router 和 `advisor` 用 `read(#129)` 读这条 entry、第 10 期的简报。用户的原文除了占位符一个字不动：首尾的空白、对不上任何附件的占位符、开头的 `@名字` 都留着。

上限沿用现有的：单个 16 MiB；一句话最多 20 个；名字过 `attachmentName`（它保证了名字是一段合法的路径，而且不超过 240 字节）。带了附件时 `text` 可以是空白。界面上附件怎么拖进输入框是第 12 期的事。试验台的 `say --file` 先调现有的上传接口，再带着上传的 ID 说话。

**接口**（第 7 期的六个之外，试验台要用的；K14）

| 接口 | 成功 | 做什么 |
|---|---|---|
| `POST /api/coordinators` | 201，全貌 | 参数加可选的 `routerMode`、`features`（只收认识的开关，值是布尔） |
| `POST /api/coordinators/:id/messages` | 201，`{ rev, entry }` | 参数加可选的 `to`、`via`（`session`：在那个 Worker 的会话里说的，只在给了 `to` 时收）、`reactivate`（重新启用一个归档的 Worker，只在明确给了 `to` 时看）；9b 加 `attachments`（上传的 ID），带了附件时 `text` 可以是空白。`entry.to` 是解析后的收件人 |
| `PATCH /api/coordinators/:id` | 200，概况 | 改 `title`、`routerMode`，给哪个改哪个，两个都给时一起成或一起不成 |
| `POST /api/coordinators/:id/questions/:n/answer` | 200，`{ question, entry }` | 回答 |
| `POST /api/coordinators/:id/workers/:name/interrupt` | 200，`{ entry }` | 打断 |
| `POST /api/coordinators/:id/workers/:name/hand-back` | 200，`{ entry, blocked }` | 交回 |
| `POST /api/coordinators/:id/end`、`/reopen` | 200，概况和 Router 的状态 | end 和 reopen |
| `GET /api/coordinators/:id` | 200 | 全貌里加：Question（每个带 `askedEntry`、`forWorker`、`status`、`statusSince`、回答或取消的原因、谁取消的）；设置的 `routerMode` 和 Router 现在那条会话的 `mode`；`features`（算上默认之后的）；每个 Worker 的 `interruptible`、`waitingFor`、`canHandBack` |
| `GET /api/coordinators/:id/thread` | 200 | `user.message` 带上 `to`、`via`、`held`、`heldDetail`；9b 加 `attachments`（ID、名字、类型、大小、宽高、路径、送到的时间）。同一个 `seq` 的 `held` 会从 `attachments` 变成空或 `dropped`，重读看得到 |

2026-12-11：上表里今天已经有的是 Question 的回答（改成了按组：`POST …/question-groups/:group/answer`）、`messages` 的 `attachments`、`PATCH` 的 `title`、`end` 和 `reopen`。随 10a 那一批做的只有三处：`POST /api/coordinators` 的 `routerMode`，`PATCH` 的 `routerMode`，全貌里现在这条会话的 `mode`；写法以 [clocks-and-recovery.md](clocks-and-recovery.md)「接口和试验台」为准。`features` 这一批不收（还没有哪个功能读它）；`to`、`via`、`reactivate`、打断、交回和各个 Worker 的 `interruptible` 在直通和打断那一批做，写法以下面「直通和打断这一批的接口」为准。

拒绝的各是什么：

| 情况 | 状态码和错误码 |
|---|---|
| Coordinator、Question、Worker 不存在；明确给的 `to` 不存在 | 404 `not_found` |
| `:n` 不是正整数；`option` 不是这个 Question 的；`option` 和 `text` 都没给；`PATCH` 的请求体是空的；`title` 含换行、空白、过长；`routerMode`、`features` 里有不认识的值 | 400 `invalid_request` |
| Coordinator 已经 `ended`（说话、回答、打断、重试、改名、换模式、再 end） | 409 `coordinator_ended` |
| reopen 一个 `open` 的 | 409 `coordinator_not_ended` |
| Question 已经不是 `open` | 409 `question_not_open` |
| Worker 归档了（说话时带着 `reactivate` 的除外），或者会话是死的（`message` 里写明是哪一种） | 409 `worker_unavailable` |
| 打断时没有回合可打断（`message` 里写明是只剩后台任务还是没在工作） | 409 `worker_not_working` |
| 附件的那一组有不对的（现有的错误码；上传那一步自己的 400、429 不变） | 409 `attachments_invalid` |

提交的顺序和第 7 期一样分两步：先单独提交 `packages/http` 的类型，不加 `API_VERSION`；再把 Server 的路由、`schemas.ts`、`api-contract.ts`、`packages/connection` 的 `API_VERSION` 和 `pnpm api:contract --record --base HEAD` 追加的指纹一起提交。9a 和 9b 各合入一次，各加一次 `API_VERSION`。

试验台加命令：9a 是 `answer`、`interrupt`、`end`、`reopen`、`rename`、`mode`，`new` 加 `--in-project`、`--no-notify-router`，`say` 加 `--to`；9b 是 `say --file`。

**直通和打断这一批的接口**（2026-12-11，API 98，G5；上面两张表里 `to`、`via`、`reactivate`、打断、交回、`blocked`、`canHandBack`、`worker_unavailable` 的写法作废）

| 接口 | 成功 | 做什么 |
|---|---|---|
| `POST /api/coordinators/:id/messages` | 201，`{ rev, entry }`（不变） | 请求加三个可选的字段：`to`（Worker 的名字）、`via`（只有 `session` 一个取值，只在给了 `to` 时收）、`reactivate`（布尔，只在给了 `to` 时看）。发给了谁读 `entry.to` |
| `POST /api/coordinators/:id/workers/:name/interrupt` | 200，`{ rev, entry }` | 用户打断；`entry` 是那条「要求打断」的记录 |
| `POST /api/coordinators/:id/workers/:name/hand-back` | 200，`{ rev, entry }` | 交回；`entry` 是那条「交回」的记录 |
| `GET /api/coordinators/:id` | 200 | `workerStates` 的每一项加 `directTalk`、`interruptible`（布尔）；`state` 是 `waiting_user` 时 `waitingFor` 多一个取值 `conversation` |
| 读 entry 的几个接口（`thread`、`thread/:seq`、`blocks/:n`） | 200 | `user.message` 的内容加 `via`（`session`；不带就是在 Router 的输入框里说的）和 `opens`；`worker.turn_end` 的内容加 `userTalked`；`SystemEvent` 加四种（见「数据变动」） |
| `GET …/workers/:name/items` | 200 | 不变。`MessageOrigin` 加 `coordinator_handback` |

三个写的接口成功之后和现有的命令一样发一次 `coordinator.updated`（粗刷新），不加新的推送事件，Web Push 不变。

| 情况 | 包的拒绝 | 状态码和错误码 |
|---|---|---|
| 明确给的 `to`、路径里的 Worker 不存在 | `worker_not_found` | 404（现有） |
| 没给 `to` 而带了 `via` 或 `reactivate`；`via` 不是 `session` | `schemas.ts` 先拦；包的 `say` 自己也拒绝（`invalid_message`） | 400 `invalid_request` |
| Coordinator 已经 `ended` | `coordinator_ended` | 409（现有） |
| 对上的 Worker 归档了（明确给了 `to`、带着 `reactivate` 的除外） | `worker_archived` | 409 `coordinator_worker_archived` |
| 它上一轮的记录还没到齐（说话、交回、重新启用） | `worker_settling` | 409 `coordinator_worker_settling` |
| 打断时没有回合可打断（`message` 里写明是只剩后台任务还是没在工作）；打断一个归档的 | `worker_not_working` | 409 `coordinator_worker_not_working` |
| 交回时用户不在和它直接谈 | `nothing_to_hand_back` | 409 `coordinator_nothing_to_hand_back` |

五个新的拒绝加进包的 `CoordinatorsRefusal`（`host.ts`），Server 的 `coordinatorCommand` 照现有的写法映射，`api-contract.ts` 的 `API_COORDINATORS.errors` 和 `API_ROUTES` 各加上。提交分两步（和第 7 期一样）：先单独提交 `packages/http` 的类型，不加 `API_VERSION`；再把 Server 的路由、`schemas.ts`、`coordinator-views.ts`、`api-contract.ts`、`packages/connection` 的 `API_VERSION`（97 改 98）和 `pnpm api:contract --record --base HEAD` 追加的指纹一起提交。

试验台（`apps/e2e/src/coordinator-bench.ts`，G6）：

- `say <ID> <话> [--to <名字>] [--in-session] [--reactivate]`：`--in-session` 是 `via: 'session'`，要和 `--to` 一起给。打印记下的 entry 的 `seq` 和 `to`。
- `interrupt <ID> <名字>`、`hand-back <ID> <名字>`：打印记下的 entry；被拒绝时打印错误码和 `message`，退出码非 0。
- `show` 里每个 Worker 的那一段带上 `directTalk`、`interruptible`、`waitingFor`（它打印的是全貌，接口加了就有；确认一下没有被摘掉）。它只打印名单里的系统记录（`RECENT_SYSTEM_EVENTS`），把四种新的加进去，不然走查时在 `show` 里看不到。

被否决的：

- 带附件的话先记下、先送给 Router，路径后补：Router 会在文件还没到设备时就把事情交出去。
- 把附件的字节存进包的表：`foundation/08` 定的是字节在 host。包换一个 host 时，字节放哪由那个 host 定。
- 带附件的话只挡住它自己、后面的话先走：Router 看到的先后就和用户说的先后不一样了；同一个 Worker 会先收到「按上一张图做」、后收到图。
- 只按 `input_id` 为空判断哪些直通要送：被丢弃的记录也没有输入 ID。`held` 显式区分等待文件、等待 Worker 和已经丢弃，页面能显示收下之后的进度。
- 先把文件传到设备、传成了再记 entry：暂存的字节在哪一步删都不对。先删，传到一半 Server 重启，话和文件都没了，用户重试只会得到「上传的 ID 不认识」；不删，重试会把同一句话记两遍。
- 文件明确送不过去时把话照送、缺的附件标一句「没送到」：Router 会照着一句缺了材料的话去调度。
- 把 `deliverFiles` 放在 Coordinator 的包里：发 `attachment.stat`、`attachment.write` 要经 SessionRunner，那是会话包和设备之间的那一层；将来别的使用者也要用。
- `in-project` 的内置工具调用只在回合结束时记：它的一个回合可能有几分钟，这期间用户看不到它在做什么。
- 用读的那一刻的 `currentTurn` 给内置调用编回合号：回合结束的事件交到时计数已经加过一了，补记的会差一个回合；几个回合积压着时还会把后一个回合的调用记到前一个名下。
- 自己开的回合进行时照样送新的 batch，靠给每次工具调用记回合号、重试时再剔掉不相干的：一次还没看到回合结束的尝试，说不清哪些调用是它的。等那个回合结束再送，只多等一个回合。
- 界面和试验台各自解析 `@名字`：两处会不一样。
- end 时把 Router 和 Worker 的会话登记成结束：reopen 就接不上原来的会话了。
- end 一律把 Router 记成「`stopped`，原因是 end」：空闲时 end 的，reopen 会去重送一个不存在的 batch；等额度时 end 的，reopen 会在额度没恢复时立刻再送。
- reopen 等旧进程都退出、旧事件都交完再放行：设备不在线时证明不了进程退出了，reopen 会一直卡着。输入这一头靠 `stop_after` 划界就够；事件那一头的差别只在一条回复上不上 Thread。
- reopen 之后程序替被停下的 Worker 接着做：end 是用户的决定，接着做什么该由 Router 在下一次被叫醒时定；第 10 期的全局静默会在没人工作而 Task 没做完时叫醒它。
- Worker 只剩后台任务时，打断顺手把后台任务都停掉：那是另一件事（协议里是 `session.stop_task`，一个一个停），第一版没有入口；如实说打断不了。
- 用户的话在那个 Worker 的记录没到齐时先收下、到齐了再送：10a 的 `message_worker` 走过这条路（「暂收」），在「收下了但还没送」和设备副本两份状态上返工了几轮，最后删掉、改成拒绝这一次。用户的话走同一个判断；窗口只在进程没了之后的几秒里。
- 给 `crd_entries` 加一列 `via`：只有 `user.message` 有这件事，判断只在 `saidInSession` 一个函数里，放在内容里就够。
- 直接谈另记一个状态（Worker 上的一列，或者「开始」「结束」两条 entry）：它和 Thread 上的话是两份事实，要有人对齐。从最近一条输入推，没有要对齐的东西。
- 没打断成的 `interrupt_worker` 记成成功的调用、另加 `noop` 不让它进「已经做了的调用」：被拒绝的调用本来就不进，现成的路够用，Router 读到的也更直白（没有打断）。
- 重新启用时删掉它原来的 assignment：`staleTaskApprovals` 拿它们当「这个 Task 之后可能还有过改动」的证据。
- 命令的返回里带「现在什么挡着」（`blocked`）：全貌里 Worker 的 state 已经写着在等什么，多一处要对齐。
- `@名字` 对上归档的 Worker 时当成给 Router 的话：用户点了名，话悄悄去了别处更难发现。
- 交回时程序自己把那段对话拼给 Router：D247 定的是 Worker 写总结，哪些是用户的决定由听过的那一方说。

### 数据变动

包的表（迁移由 Server 生成）。标着 9b 的随附件那一步加。这一期对 `crd_` 表的写都经第 5 期的 `src/store.ts` 里的写函数，不在别处直接写表（第 11 期靠这一层记「哪一部分变了」）：

| 表 | 主键里其余的列 | 别的列 |
|---|---|---|
| `crd_questions` | `n` | `question`、`impact`；`options`（JSON：名字、说明）；`recommend`（一个 option 的名字）；`for_worker`（可以空）；`status`（`open`、`answered`、`cancelled`）、`status_since`；`answer`（JSON：`option`、`text`）、`answered_by`；`cancel_reason`；`asked_entry`；`created_at`、`updated_at` |
| `crd_notices` | `id` | `event`（这一期只有 `question`）；`ref`（指向什么：短 ID 或 `seq`）；`occurrence`（第几次）；`payload`（JSON）；`created_at`。（Coordinator、`event`、`ref`、`occurrence`）唯一。投递用的列第 11 期加 |
| `crd_attachments`（9b） | `entry`、`file_id` | `name`、`mime`、`size`、`sha256`、`width`、`height`；`path`（设备上的路径，没送到是空）；`delivered_at` |

已有的表加列：

| 列 | 说明 |
|---|---|
| `crd_entries.held` | 空；`attachments`（9b）：附件还没送到设备，这句话留着；`worker`：等同一 Worker 的先前输入或会话记录；`dropped`：这句话没有送出，以后也不送 |
| `crd_entries.held_detail` | JSON，随 entry 一起读得到（Thread 的接口里是 `heldDetail`）。留着时：最近一次的错误码、时间、试了几次。`dropped` 时：原因（附件送不过去、Worker 归档了）、哪个文件、原始的错误 |
| `crd_coordinators.ended_at` | end 的时间，end 的那个事务里记，reopen 时清掉。首页和工作页头部写哪天 end 的（第 11 期） |
| `crd_router_sessions.items_cursor`、`last_turn` | 内置工具的调用读到了哪条 item；这条会话已经处理到第几个回合结束 |

`crd_entries.input_item` 和别的引用会话 item 的列都是整数。`features` 的列不变，没写的开关读的时候按默认。

会话包的表不变：`deliverFiles` 不落库，重试靠使用者这边「留着」的 entry。

Server 的表（`apps/server/src/db/schema.ts`，9b）：`coordinator_files`：`id`、`coordinator_id`、`name`、`mime`、`size`、`sha256`、`width`、`height`（可以空）、`bytes`、`created_at`。没有外键。ID 的前缀 `cfl` 加进 `IdPrefix`。

`packages/http`：`coordinators.ts` 加 Question、附件、上面几个接口的请求和响应。

**直通和打断这一批**（2026-12-11）

- `crd_workers.tasks_after`：整数，可以空。重新启用时记成「重新启用」那条 entry 的 `seq`，只认 `entry` 比它大的 assignment。G3 加；Server 的迁移和表结构同一个提交（在库的拷贝上生成和演练，照 `apps/server/AGENTS.md`「迁移」）。这一批只有这一处表结构的变动。
- 不加列的：`via`、`opens` 在 `user.message` 的内容里，`userTalked` 在 `worker.turn_end` 的内容里（内容的类型在 `types.ts`）；`crd_questions.cancelled_by` 的 `system` 已有；引用输入的是 `input_session` 加 `input_id`（字符串。上面那句「`input_item` 都是整数」是分层之前的）。
- 四种新的 `system.event`，都是参考用的、不叫醒 Router，内容里带 Worker 的名字，`links` 里也有它（和 `session_switched` 一样的写法）：

  | `event` | 内容 | 另外 | 哪一步 |
  |---|---|---|---|
  | `questions_cancelled` | `worker`、`questions`（短 ID 的数组） | `links` 另有这几个 Question | G1a |
  | `handed_back` | `worker` | 带 `input_session`、`input_id`（那段固定的话） | G2 |
  | `worker_reactivated` | `worker` | | G3 |
  | `interrupt_requested` | `worker` | 只有用户的打断记；Router 的是它那次 `router.call` | G4 |

- `packages/http`（G5）：`CoordinatorWorkerState` 的 `waitingFor`、Worker 观测的 `directTalk` 和 `interruptible`、`user.message` 的 `via` 和 `opens`、`worker.turn_end` 的 `userTalked`、`SystemEvent` 的四种、`MessageOrigin` 的 `coordinator_handback`、两个新接口的响应、`messages` 的请求。

### 逻辑变动

**`packages/sessions`**（9b）

| 文件 | 内容 |
|---|---|
| `src/attachments.ts` | `deliverFiles`：校验三段路径、字节上限、重名和重复 ID；先看设备在不在线；`stat`、分块写、核对读到的字节数；并发共用结果和拒绝不一致的；两种错误 |
| `src/runner.ts` | `SessionRunner` 加 `statAttachment`、`writeAttachment`，和别的方法一样返回成功或错误码 |
| `src/index.ts` | 加 `deliverFiles`，和返回的那个形状的类型；`close()` 之后在路上的交付不再回结果 |
| `src/testing.ts` | 假的 SessionRunner 加：记下收到的每一块；让 `stat` 说设备上已经有；扣住和放行写文件的命令；让某一块返回指定的错误码 |

**`packages/coordinator`**

| 文件 | 内容 |
|---|---|
| `src/host.ts` | 9b 加 `readFile(fileId)`（返回一个文件的字节）和 `attachmentRetryMs`（有默认值） |
| `src/schema.ts` | 上面的表和列 |
| `src/index.ts` | 第 5 期的 `close()` 加一样：之后还在路上的附件交付回来时什么都不写 |
| `src/components/questions.ts` | Question 的数据和规则：提、取消、回答；短 ID 的解析认 `Q<n>` |
| `src/control/pending.ts` | `pendingForRouter` |
| `src/control/delivery.ts` | `pump`、`tick` 改用 `pendingForRouter`；自己开的回合进行时不送；`say` 的 `to` 和 `@名字`、可选的事务、返回里的 `blocked`；`flushDirect`；end 和 reopen |
| `src/control/attachments.ts`（9b） | 带附件的话的三步；正在送的 entry 的记号；`tick`、`recover()`、reopen 里接着送；两种送不成；超时之后那一次的例外 |
| `src/workers/sessions.ts` | 第 6 期的事件处理里加：`ended` 的 Coordinator 的事件里，把没送到的直通标成 `dropped`。另加 `blocked(tx, name)`；只由用户在会话里说的话引起的回合不送给 Router；`handBack` |
| `src/control/router-harness.ts` | 接口加 `blocked(tx)`，`describe()` 加「正在回合里」，按脚本回答的 Router 同样实现；`in-project` 的启动参数；`syncRouterItems` 和它的三个时机；回合定了归属时填内置调用的 `by_batch`、`by_attempt`；`stray` 的回合 |
| `src/workers/state.ts` | `waiting_user`（两种来由） |
| `src/workers/registry.ts` | 用户的打断；归档时列出替它问的 `open` 的 Question；`reactivate` |
| `src/tools/table.ts` | 处理函数的返回加 `noop`；「已经做了的调用」不算它 |
| `src/tools/router-tools.ts`、`worker-tools.ts` | `ask_user`、`cancel_question`、`interrupt_worker`、`set_defaults`；`notify_router`；`featureOn` |
| `src/composer/` | batch 里的 `user.answer`、`worker.message`、带附件的话；`read` 一条带附件的 entry 时换占位符；`in-project` 重送时的那一句 |
| `src/commands.ts`、`src/reads.ts` | `answerQuestion`、`interruptWorker`、`end`、`reopen`、`rename`、`setRouterMode`；Question 的读取 |
| `src/notices.ts` | `record(tx, …)`：往 `crd_notices` 写一行 |

**`packages/prompts`**：`src/coordinator/router.ts`（提问和收到回答之后、发话和打断的先后、附件的路径、`in-project` 的那一段）、`tools.ts`（五个新工具的说明和它们返回的文字，英文）、`batch.ts`（新的三种 entry；`in-project` 重送时的那一句）、`worker.ts` 或第一条输入里提 `notify_router` 的那一句按开关给；9b 加 `src/coordinator/attachments.ts` 的 `renderWithAttachments`，从入口导出。发给模型的固定文字都在这个包里，Coordinator 的包只挑数据。

**`apps/server`**：`src/db/schema.ts` 和迁移；`src/domain/agent-sessions.ts`（`SessionRunner` 的两个附件方法包 `attachment.stat`、`attachment.write`）；`src/domain/coordinators.ts`（收下附件的那一步、`readFile`、新命令的转接）；`src/http/app.ts`、`schemas.ts`（`messages` 的 `text` 在带附件时可以是空白）、`api-contract.ts`（接口和新错误码）；`src/ids.ts`；关闭时调包的 `close()`。

**`apps/e2e`**：试验台的新命令。

**文档**：`kb/docs/server-api.md`、`kb/docs/agent-messages.md`（新的文字；用户直通的话不带 `origin`；回答的 `text` 原样）、`kb/docs/glossary.md`；`foundation/08-thread.md`「附件」里「entry 的内容里记名字和路径」改成内容只记附件的 ID、路径在 `crd_attachments`。

**直通和打断这一批**（2026-12-11；上面几张表里 `flushDirect`、`blocked`、`noop`、`control/delivery.ts` 的写法作废）

| 包 | 文件 | 内容 | 哪一步 |
|---|---|---|---|
| `packages/coordinator` | `src/control/address.ts`（新） | `addressee`：`to` 和 `@名字` 的判断 | G1a |
| | `src/entries.ts`（新，顶层） | `saidInSession`、`hiddenFromRouter` | G1a |
| | `src/commands.ts` | `say` 的 `to`、`via`、给 Worker 的那一支和参数的校验（G1a）；`handBack`（G2）；`reactivate` 的那一支（G3）；`interruptWorker`（G4）。四种系统记录都在这里记 | G1a 到 G4 |
| | `src/workers/sessions.ts` | `sendToWorker` 的 `human`（含 `!human` 才记 `settling_refused`） | G1b |
| | `src/workers/events.ts` | 只由会话里的话引起的回合；混着的回合的 `userTalked`、`links`、`inferred`；系统记录的编号和三处判断 | G1a |
| | `src/workers/direct.ts`（新） | `directTalk` | G1a |
| | `src/workers/switch.ts` | `followed` 认 `user.message`（G1b）和交回的记录（G2） | G1b、G2 |
| | `src/workers/registry.ts` | `reactivate`（G3）；`interruptWorker`（G4） | G3、G4 |
| | `src/store.ts`、`src/schema.ts` | `reactivateRegistration`（含清 `settling_refused`）、`tasks_after` | G3 |
| | `src/components/tasks.ts` | `taskWorkers`、`assignedWorkerTasks` 认 `tasks_after` | G3 |
| | `src/components/questions.ts` | `cancelQuestion` 收谁取消的；程序取消的那一组 | G1a |
| | `src/reads.ts`、`src/workers/state.ts` | `waitingFor: 'conversation'`、`directTalk`（G1a）；`interruptible`（G4） | G1a、G4 |
| | `src/tools/router-tools.ts` | `list entries`、`read #n` 跳过隐藏的 entry | G1a |
| | `src/components/status.ts` | `statusView` 的最近几条 entry 跳过隐藏的 | G1a |
| | `src/components/decisions.ts`、`src/components/tasks.ts` | `missingIds`、`setTaskStatus` 的认可 entry：隐藏的算不存在 | G1a |
| | `src/board.ts` | `boardRecord`：Worker 的记录挑上 `directTalk`；`read A<n>` 的 `turnEnd` 对隐藏的回合给空 | G1a |
| | `src/tools/work-tools.ts` | `interrupt_worker` | G4 |
| | `src/composer/batch.ts`、`src/composer/brief.ts` | 混着的回合多的那一句；四种系统记录的文字；给 Worker 的简报里交回的记录写成那段固定的话（G2） | G1a 到 G4 各加各的 |
| | `src/host.ts`、`src/index.ts`、`src/types.ts` | 新的拒绝、导出的命令、内容的类型 | 各步 |
| `packages/prompts` | `src/coordinator/router.ts` | 用户在直接谈的 Worker（G1a）；打断和发话的先后、什么时候打断（G4） | G1a、G4 |
| | `src/coordinator/board.ts` | Router 读 Worker 时「用户在和它直接谈」 | G1a |
| | `src/coordinator/worker.ts` | 交回的那段话 | G2 |
| | `src/coordinator/work-tools.ts`、`refusals.ts` | `interrupt_worker` 的说明、返回和两种拒绝 | G4 |
| | `src/coordinator/direct.ts`（新）、`batch.ts` | 四种系统记录给 Router 看的文字（今天不认识的系统记录是把内容按 JSON 原样给的）、程序取消 Question 的原因；`workerTurnText` 的混着的回合那一句 | G1a 到 G4 各加各的 |
| `packages/http`、`packages/connection` | | 见「数据变动」；`API_VERSION` | G5 |
| `apps/server` | `src/http/app.ts`、`schemas.ts`、`api-contract.ts`、`src/domain/coordinators.ts`、`coordinator-views.ts`；迁移（G3） | 两个接口、`messages` 的三个字段、全貌的字段、拒绝的映射 | G3、G5 |
| `apps/e2e` | `src/coordinator-bench.ts` | 三处命令；`RECENT_SYSTEM_EVENTS` 加四种 | G6 |
| `apps/web` | 见 [web.md](web.md)「直通和打断这一批的界面」 | | G7、G8 |

文档（各步改自己那一部分，和代码同一个提交）：`packages/coordinator/AGENTS.md`；`kb/docs/agent-messages.md`（交回的那段话和新的 `origin`、混着的回合那一句、四种系统记录、用户直通的话不带 `origin`）；`kb/docs/glossary.md`（直通、直接谈、交回、重新启用、`waitingFor`、四种系统记录的名字）；`kb/docs/server-api.md`「Coordinator 的 HTTP 接口」（G5）；`kb/docs/verification-steps.md`（G9）；`foundation/12-sessions-clock-faults.md`「故障」里 D281 那一句补上 `@名字` 和交回（G1b）。

### 实施步骤

每步先写测试。先 9a，合入、走完验收标准 1 到 7，再 9b。

9a：

- [x] `crd_notices` 和 `record`；`ask_user` 记一条、事务回滚时没有、重复的写不进
- [x] Question：表、三个动作和各自的校验、回答和取消抢同一条、`waiting_user` 和它的进入时间、读取、`links` 里的 `Q<n>`、归档时的提醒
- [x] Question 的 Server 接线与试验台答题命令。`ced82595` 为 API 83，随桌面答题界面同批交付。定向覆盖回答权限、读模型及粗刷新，已用旧库副本验证升级与事务失败回滚。
- [x] 桌面 Question。真实提问、答题、续做和状态变化已验，首页定位修复 `3083f447` 通过开发页面和生产构建复验。见[桌面 Question 验收记录](#桌面-question-验收记录)。
- [ ] `pendingForRouter`，`pump` 和 `tick` 改用它（这一步只有跳过 `dropped` 的那一半）
- [ ] （2026-12-11：由下面「直通和打断这一批」的 G1a、G1b、G3 替代，做完在这里打勾；括号外是原来的写法）直通：`to` 和 `@名字` 的判断（property test：任意开头的文字，结果和规则一致；发出去的文字一个字不变）、`flushDirect`、不叫醒、回合结束指回这句话、返回里的 `blocked`；重新启用归档的 Worker（带和不带 `reactivate`、`@名字` 不触发、会话是死的时整个回滚、Router 的 `message_worker` 照旧被拒）
- [x] （同上，G1a、G2）在会话里直接谈和交回：`via` 只在给了 `to` 时收；这句话和只由它引起的回合 `expects` 是空、Router 没有被叫醒、`list` 和 `read` 读不到；混着的、指不回的、出错的回合照常；`waiting_user` 的第二种来由和它的进出；程序取消 Question、和回答抢同一条；`handBack` 的条件、指回、连点两次
- [x] （同上，G4）打断：Router 的工具的三种返回和 `noop`；用户的命令；先打断再发话的先后（会话包保证，这里验命令发出的顺序）；收下输入、第一条 assistant 消息之前打断；只剩后台任务
- [ ] end 和 reopen：Router 四种状态各一条；每种被拒绝的；reopen 重送；end 之后马上 reopen 再说话；end 时排着的直通标成 `dropped`；`ended` 时到的会话事件和工具调用；设备够不着时 reopen；包的 `close()`
- [x] 改名、换模式；一条 Router 会话的模式是怎么定的三种情况；改名和第一次写 Status 的先后（2026-12-11：改名已经随第 9 期做了；换模式和「三种情况」随 10a 那一批做，[clocks-and-recovery.md](clocks-and-recovery.md) 的 S7，做完在这里打勾）
- [x] （随 10a 那一批做，同上 S7；Server 的接口在 S8a，试验台的 `mode`、`new --in-project` 在 S8b，验收标准 6 在 S10）`in-project`：启动参数；`syncRouterItems` 的三个时机（漏了 `onChange`、两个回合的结束一起到、没有回合结束就丢了进程、`onChange` 和回合结束反着到）；内置调用的归属只填一次、`stray` 的一直是空；自己开的回合进行时不送 batch、结束时送
- [ ] `featureOn`、`notify_router`；`set_defaults` 的每一条规则
- [ ] 提示词和工具的说明，快照
- [ ] Server：接口和每种拒绝、记指纹（两步提交）；试验台的命令
- [ ] 验收标准 1 到 7，用 `pnpm stack` 和试验台
- [ ] 文档

9b：

- [ ] 会话包的 `deliverFiles`：三段路径、字节上限、重名的校验（property test：任意字符串，过得了校验的一定是一段合法的路径，而且加上 `.part` 不超过 255 字节）；分块；已有不重传、读字节的函数没被调；空文件；并发共用结果、不一致的被拒绝；一组里一个失败；两种错误按错误码分；设备不在线不发命令；`close()`
- [ ] `renderWithAttachments`：首尾的空白、对不上的占位符、没被提到的附件的先后、开头的 `@名字`（并进 `packages/prompts/test/verbatim.property.test.ts`，同时加上 `user.answer`）
- [ ] 附件：收下时整组校验；三步；「留着」挡住后面的（给 Router 的和给同一个 Worker 的）；等一等就好的重试和间隔；在每两步之间重启后接着送、最后恰好送出一次；明确送不过去记成 `dropped`、后面的接着走；超时之后那一次的例外；传的途中 end、reopen；Worker 中途被归档；`read` 时换占位符
- [ ] Server：存字节的表和迁移、接口、记指纹；试验台的 `say --file`
- [ ] 验收标准 8、9，用 `pnpm stack` 和试验台
- [ ] 文档

直通和打断这一批（2026-12-11。G 是这一批的步号；类别对应派给谁：核心后端、简单后端、前端、验证）：

```
G1a ──┬── G1b ──┬── G2 ──┐
      │         └── G3 ──┼── G5 ──┬── G6 ──────────┐
      └── G4 ─────────────┘        └── G7 ── G8 ────┴── G9
```

- G1 拆成两步（审阅之后）：G1a 管「谁看得到什么」，G1b 管「送输入这条路上的失败和换会话」。G1a 做完时直通和直接谈已经能用，只差两处：到线的 Worker 还会拒绝用户的话（`worker_failing`，G1b 改成清零），简报丢了时不重带用户的话（G1b）。
- G4 逻辑上不依赖 G1a，但两步都改 `commands.ts`、`reads.ts`、`composer/batch.ts`、`packages/prompts/src/coordinator/router.ts` 和它们的快照，同一个工作区里排在 G1a 后面。G1b 和 G4 可以并行：一个在 `workers/sessions.ts`、`workers/switch.ts` 和测试里，一个在 `workers/registry.ts`、`tools/work-tools.ts`、`commands.ts`、`reads.ts`。
- G2、G3 都要 G1b（都传 `human`，G2 另要 `followed`），互不依赖（一个在 `handBack`、`switch.ts` 和 `composer/brief.ts`，一个在 `registry.ts`、`tasks.ts` 和迁移；都往 `commands.ts` 加各自的一支）。它们和 G4 也可以并行，`commands.ts` 各加各的函数。
- G5 要 G1a 到 G4 都做完。G6、G7 都只要 G5，可以并行；G8 要 G7；G9 要 G6 和 G8。
- 内容的形状（`via`、`opens`、`userTalked`、四种系统记录、`directTalk`、`interruptible`、五个拒绝的名字）以这份 spec 为准，G1a 到 G4 各自落进 `types.ts`；要改的回来改这份 spec。

- [x] **G1a 直通和在会话里直接谈**（核心后端；没有依赖）
  - 做：「方案」的「直通」「在会话里直接谈」两节，这几样除外：重新启用的那一支（这一步里对归档的 Worker 一律 `worker_archived`，G3）；`sendToWorker` 的 `human`、`followed`（G1b）。「对 Router 隐藏」那张表里标着这一批要改的每一行都在这一步。
  - 测试（`seam(options, new ScriptedRouter())`：Worker 的会话是真的会话包加 `FakeRunner`；没写的用 `scripted()`）：
    - `addressee` 的 property test（固定种子）：任意开头的文字，结果和规则一致（合法的名字加空白或结束才算、紧跟标点的不算、对不上的给 Router、明确的 `to` 优先）；发出去的文字一个字不变（并进现有的 `verbatim` 那一类测试）。没给 `to` 而带 `via`、带 `reactivate` 直接调 `say` 各一条，被拒绝。
    - 验收标准 11、12 的每一句各一条；连说三轮只有第一句带 `opens`，Router 给它发过话之后再说的第一句又带。「记录还扣着」用 `hold` / `release`；「不知道归谁」用 Codex 的 Worker 两条候选造。
    - **泄漏测试**（一条，守着「对 Router 隐藏」那张表）：用户在会话里说的话和 Worker 的回复里各带一个别处不会有的记号串，直接谈两轮之后把给 Router 和 `advisor` 看的东西全取一遍：之后每一次尝试送出的 batch 的文字、Router 的简报、`read_status`、`list` 的每一种、`read` 每一个读得到的 ID（每条 entry 的编号、那个 Worker 的名字、每个 Task、每个 Artifact）、`advisor` 的同一套。断言：哪里都没有这两个记号串，也没有那几条隐藏的 entry 的编号（`#n`）；按编号读它们答没有；把编号写进 `record_decision` 的 `links`、当成 `set_task_status` 的认可 entry 都被拒绝。场景里要有：那个 Worker 在直接谈的回合里交了一个 Artifact；一个混着的回合（有 `inferred` 的也造一条）；会话里说的一句话没送到（`input_failed`）；直接谈时会话丢了（`lost`）而只有那一句没确认（不记、不叫醒）；直接谈时进程没了（`failed`，照常叫醒、记录里没有那一句的编号）。先让它失败一次：五处过滤一处都没加时它要红。G1b、G2、G3 各往这条测试里加自己的场景（见各步）。
    - `automatic`：会话里说的话没送到时是假，程序自己发的输入没送到时是真（去掉之前算的）。
    - 时钟：直接谈的 Worker 过了 `idleRemindMs` 没有 `worker_idle`，过了 `quietMs` 没有 `quiet`；`@名字` 的不算直接谈，照常提醒。
    - `hiddenFromRouter`：对 10b 做完时的各种 entry（现有测试造得出的每一种）一条都不命中。
    - 文字的快照：混着的回合那一句、`questions_cancelled`、Router 读 Worker 的那一句、Router 的提示词。
  - 完成标准：验收标准 11、12 过；泄漏测试过，而且它覆盖了那张表里标着要改的每一行（在总结里逐行写对应的是哪个断言）；`packages/coordinator` 里 `pnpm test` 全过（含 `boundaries.test.ts`），现有测试不改断言的意思（Router 的提示词和 `board` 的快照会变）。
- [x] **G1b 人的话清零，和换会话时带上用户的话**（核心后端；依赖 G1a）
  - 做：「直通」里的两条：`sendToWorker` 的 `human`（先计后清、不因到线拒绝、`!human` 才记 `settling_refused`），`say` 传上它；`followed` 认 `user.message`。`foundation/12`「故障」里 D281 的那一句。
  - 测试（`seam`）：验收标准 15 的每一句各一条，交回的那一种在 G2、重新启用的在 G3（到线之后在会话里说、`@名字` 各自清零，Router 之后的话不再被拒；死亡在副本上、事件还扣着时说话：次数先计后清，事件放行之后还是 0；`pending` 时被拒、Thread 上什么都没有、`settling_refused` 是空；三种换会话，新会话的输入是简报加原样的话、entry 改指了、那个回合的回复指得回来而且照「只由会话里的话引起」不送；简报丢了时 `followed` 带上用户的话）。泄漏测试加一个场景：直接谈之后换会话，给 Worker 的简报里有那两个记号串，给 Router 的东西里还是没有。
  - 完成标准：验收标准 15 过（交回和重新启用的两句除外）；`worker-failures`、`worker-settling`、`worker-switch` 几个现有的测试文件不改断言全过。
- [x] **G2 交回**（简单后端；依赖 G1b）
  - 做：「方案」的「交回」一节。
  - 测试（`seam`）：验收标准 13 的每一句各一条；交回的输入在回合中送达、在回合之间送达各一条；会话是死的时交回换了会话、简报后面是那段话、简报的「发给它的话」里有用户说的那几句和这段话，简报丢了时 `followed` 重拼出同一段；到线的 Worker 交回之后 `fail_streak` 是 0；交回之后再在会话里说的第一句带 `opens`；交回之后空闲从那个回合结束算起；`handed_back` 的文字和那段固定的话的逐字快照；泄漏测试加一个场景：交回之后 Router 看得到的只有 `handed_back` 和 Worker 的总结，之前那两轮还是哪里都没有。
  - 完成标准：验收标准 13 过。
- [x] **G3 重新启用**（核心后端；依赖 G1b）
  - 做：「方案」的「重新启用」一节；`tasks_after` 的列和 Server 的迁移（同一个提交）；`packages/coordinator/test/schema.test.ts` 和 Server 的 `test/sessions-schema.test.ts` 跟着改。
  - 测试（`seam`）：验收标准 14 的每一句各一条；归档期间那条会话的回合结束到了、再重新启用：话没有被 `worker_settling` 拒绝；`pending` 时带 `reactivate`：被拒、Worker 还是归档的；`tasks_after` 的三处读法（`taskWorkers`、不带 `batch` 的 `assignedWorkerTasks`、空闲和停滞记录里列的 Task）、带 `batch` 的历史分配边界和 `staleTaskApprovals` 的历史证据；重新启用之后它又被归档：「最后的实现者」只按之后的 assignment 算；直接谈到一半被 Router 归档、再重新启用：这一句带 `opens`；归档前这条会话上留着 `settling_refused` 的，重新启用之后是空的，第一个回合的记录不点名旧的调用；到线之后被归档的 Worker 重新启用，`fail_streak` 是 0；旧库升级之后新列是空、行为不变。
  - 完成标准：验收标准 14 过；迁移在库的拷贝上演练过。
- [x] **G4 打断**（核心后端；没有依赖）
  - 做：「方案」的「打断」一节；`workerDetails` 的 `interruptible`；Router 的提示词和 `interrupt_worker` 的说明。10b 的停滞提醒给 Router 看的那段文字里加一句可以打断（`packages/prompts/src/coordinator/clocks.ts`）。
  - 测试（`seam`）：验收标准 16 的每一句各一条。「回合的记录还扣着时马上发话」用 `hold` / `release`，`advisor` 的 Worker 配上过了阈值的 context 再测一遍没有换会话、空闲后 Router 再派活才换；「抢先正常结束」让假 Runner 在收到打断之前交出 `completed`；包重新造出来（模拟 Server 重启）之后不打断下一个回合（`seam` 里是设备本地的会话包，守的是它记着打断的是哪个回合；经代理、设备离线时排着的打断这条测试覆盖不到，见「风险与待定」）；`interruptible` 和 `interruptWorker` 的结果在同一个时刻一致（四种结果各造一次）。文字的快照。
  - 完成标准：验收标准 16 过；工具表的快照里多了 `interrupt_worker`，Worker 的工具表里没有它。
- [x] **G5 Server 的接口**（简单后端；依赖 G1a 到 G4）
  - 做：「直通和打断这一批的接口」；`kb/docs/server-api.md`。两步提交。
  - 测试（`apps/server/test/coordinator-api.test.ts` 那一类）：验收标准 17；`messages` 不带新字段时和 API 97 的行为一样；全貌里归档的 Worker 的 `directTalk`、`interruptible` 是假。
  - 完成标准：验收标准 17 过；`pnpm api:contract` 认 98；根目录 `pnpm test --changed` 和 `pnpm typecheck` 过（Web 的假 Server 和契约测试会因为类型多了字段而要补默认值，补到能编译为止，界面留给 G7）。
- [x] **G6 试验台**（简单后端；依赖 G5）
  - 做：上面试验台的三处，和 `RECENT_SYSTEM_EVENTS` 的四种。
  - 完成标准：对着 `pnpm stack` 各跑通一次（`say --to`、`--in-session`、`--reactivate`、`interrupt`、`hand-back`，和各自的一种拒绝），输出留在 scratch 目录。
- [x] **G7 Web：看得到**（前端；依赖 G5）
  - 做：[web.md](web.md)「直通和打断这一批的界面」的 P1 到 P4（假 Server 和契约测试、Thread、Workers 栏、会话里的气泡和手上 Task 的小条）。
  - 完成标准：见 web.md 那一节。
- [x] **G8 Web：做得了**（前端；依赖 G7）
  - 做：同一节的 P5 到 P8（在 Worker 的会话里说话和重新启用、状态行和交回、打断、Router 输入框的 `@名字`）。
  - 完成标准：见 web.md 那一节；`pnpm test:stories` 过。
- [x] **G9 实机走查**（验证；依赖 G6、G8）
  - 做：把下面的 Y1 到 Y5 写进 `kb/docs/verification-steps.md`（接在「Coordinator 的时钟（10b）」后面，另起一节），用 `pnpm stack`、试验台和真实的 Sonnet 各走一遍；页面上的入口在同一套 stack 的页面里各点一次（说一句、交回、打断、重新启用、`@名字`）。
  - 完成标准：验收标准 19；证据在 scratch 目录的 `Y1/` 到 `Y5/`。

### 测试与验证

包的测试用第 5 期的两套环境，没写明的用「脚本」。「接缝」用真的会话包加假的 SessionRunner，守的是两个包之间的先后；会话包自己的测试只证明 `deliverFiles`，不拿它证明一句话送出去了。

| 规则 | 测试 |
|---|---|
| `ask_user` 成功时 `crd_notices` 里恰好一行（`question`、`Q<n>`、第 1 次），被拒绝时没有 | 「脚本」 |
| Question 的三个动作和校验；回答和取消只有一个成；两次回答；替同一个 Worker 问的两个 Question；`waiting_user` 的进出，会话没有安静下来的时间时也有进入时间；`links` 里的 `Q<n>`；空白的 `text` | 「脚本」 |
| 回答之后 Router 把答案转给了替它问的那个 Worker | 「接缝」，看 Worker 会话收到的输入 |
| 对一个归档的 Worker 说话：不带 `reactivate` 被拒；带了，它回到 `active`、还是原来那条会话、话送到了，Thread 上多一条「重新启用」的记录，Router 没有被叫醒，下一个 batch 里看得到；它的回合结束照常叫醒 Router | 「接缝」 |
| 直通不叫醒 Router；显式的 `to` 优先于 `@名字`；Worker 的回复指回用户的话；Codex 的 Worker 两条候选时不指回、回复照常记下并叫醒 Router | 「接缝」 |
| 在一个空着的 Worker 的会话里连说三轮：Router 一次没有被叫醒，之后送给它的 batch 里没有这三轮；Worker 是 `waiting_user`。交回之后：Worker 收到带 `origin` 的那段话，它的回复叫醒了 Router、指回交回的记录。正在做 Router 派的活时在会话里插一句：那个回合照常叫醒 Router，batch 里没有那句话的内容。有替它问的 `open` 的 Question 时在会话里说话：Question 是 `cancelled`、`cancelled_by` 是 `system`；`@名字` 时没有取消 | 「接缝」 |
| 直通给一个够不着的 Worker：输入留着，返回里有原因；够得着之后送出去了，没有别的操作 | 「接缝」，让设备离线、让假 host 说 Claude 被暂停 |
| 打断：`turn` 才记录；收下了输入、第一条 assistant 消息之前打断，回合以被打断结束、Router 没被叫醒；只剩后台任务时用户的被拒绝、Router 的返回如实说明且不进「已经做了的调用」；抢先正常结束的照常叫醒；重启后不打断下一个回合 | 「接缝」 |
| end 时 Router 是 `idle`、处理到一半、等额度、已经 `stopped`：end 之后的状态和 reopen 之后做的各是什么；等额度的 reopen 后没有立刻再送 | 「接缝」，假时间 |
| end 时各会话上排着的输入：会话包的 `ended` 上列着它们，排着的直通标成了 `dropped`、reopen 之后没有进 batch；end 之后到点的额度、排着的恢复都没有发出命令 | 「接缝」，假时间 |
| end 提交之后、停的命令还没发出去时重启；发了还没确认时重启：停最后都发出去了 | 「接缝」 |
| end 之后停的命令还扣着就 reopen、说一句（给 Router 的、直通的各一次）：结束事件放行之后这句话送出去了，没有被判成失败 | 「接缝」，扣住停的命令 |
| 设备不在线、Claude 被暂停时 reopen：成功；够得着之后重送的 batch 发出去了 | 「接缝」 |
| end 时 Router 处理到一半，reopen 之后重送、换了会话、附着已经做了的调用 | 「接缝」 |
| `ended` 时晚到的事件和工具调用不留记录 | 「接缝」 |
| `in-project`：内置工具的调用进 Thread、回合号对、不重复；漏了回调由回合结束补上；两个回合的结束一起到，各归各的；没有回合结束就丢了进程，最后的调用补上了；回合结束对到尝试时归属填上、之后不变，出错的回合的也填得上，`stray` 的一直是空；不进「已经做了的调用」 | 「接缝」，Router 的原生消息里带内置工具的调用 |
| 自己开的回合进行时来了用户的话：batch 等它结束才建；它调的 Coordinator 工具不属于任何 batch | 「接缝」 |
| `notify_router` 关着时工具列表里没有它、调它被拒绝；`features` 是空的旧 Coordinator 按默认开着 | 「脚本」，经 MCP 的转接 |
| `set_defaults`：只改一项、换 Agent 时的清空、`reset`、四个都没给、`advisor` 设 Codex；已经开了的 Worker 不变 | 「脚本」 |
| 改名之后 Router 第一次写 Status 带的 `title` 不用，两个谁先到都一样 | 「脚本」 |
| `pendingForRouter`：只有 `dropped` 的；参考用的、留着的、要回应的依次排着；留着的放行之后；第一条就明确失败。每种看建了几次尝试、batch 里有什么 | 「接缝」（9b） |
| `deliverFiles`（验收标准 10 的前五条） | 会话包自己的测试，假 SessionRunner 记下收到的块 |
| 带附件的话：送到之前不进 batch、后面的话等它；给同一个 Worker 先带图后纯文字，Worker 收到的先后；等一等就好的重试；在收下之后、传到一半、传完而送出的事务之前各「重启」一次，最后恰好送出一次 | 「接缝」，假 SessionRunner 扣住和放行写文件的命令（9b） |
| 传的途中 end：成功回来什么都没写；reopen 之后送出去了。传的途中 end 再马上 reopen：旧实例的那一次回来不会多送一遍 | 「接缝」，扣住的 Promise 和 end、reopen 交错（9b） |
| 文件明确送不过去：这句话是 `dropped`、有一条只给用户看的说明、没有输入发出、后面的话进了 batch；上一次超时之后的第一次明确错误不判 | 「接缝」，假 SessionRunner 让一块返回明确的错误（9b） |

Server 的测试：每个新接口一条成功的，加上表里每种拒绝；`ended` 之后各接口得到什么；带附件说话时暂存的字节搬进了新表、暂存表里没有了；别人上传的 ID、重复的 ID、重名的被当场拒绝，暂存的还在；`say` 被包拒绝时整个事务回滚、暂存的还在。

真实的走查用 `pnpm stack up --codex` 和试验台，项目和第 8 期一样克隆进 stack 的目录，按 `kb/docs/verification-steps.md` 的写法记。验收标准 5 的导出再导入用 stack 的 `server kill`、换库文件（删掉 `-wal`、`-shm`）、`server start`。走查里如果要让 Claude 暂停，只动 stack 自己的那个文件（`<run.root>/agent-home/.halt.claude`），不碰 `~/.halt.claude`：它会停掉本机 live 和 dev 的全部 Claude 会话。

这一期改了 Server 的接口，9a、9b 各自收尾时在根目录跑 `pnpm test --changed` 和 `pnpm typecheck`；不动托管专属的代码，不用跑 `test:hosted`。

**直通和打断这一批**（2026-12-11）

包的测试用现有的两套环境（`test/support/world.ts`）：`scripted()`，和 `seam(options, new ScriptedRouter())`（Worker 的会话是真的会话包加 `FakeRunner`，事件可以用 `hold` / `release` 扣住和放行）。这一批的规则几乎都落在「副本到了、事件没到」的先后上，所以每一步的测试都写明了哪几条要用 `hold` / `release` 造这个窗口（见各步）；时间一律用假时钟。上面那张表里直通、直接谈、打断、重新启用的几行是原来的写法，以各步写的测试为准。Server 的测试照验收标准 17。Web 的见 [web.md](web.md)。

每一步收尾在根目录跑 `pnpm test --changed` 和 `pnpm typecheck`；G7、G8 另跑 `pnpm test:stories`。不动托管专属的代码，不用跑 `test:hosted`。这一批不改会话包和 Dispatcher，对着真实的 claude 的走查统一在 G9：下面的 Y1 到 Y5，另外重走一次 W1（`sendToWorker` 改过，连着失败的记账没有被改坏）。

`kb/docs/reliability-checklist.md` 命中的几项，各步收尾时照着核对：

- R1（G5、G7）：接口加了字段和拒绝，假 Server 和试验台跟上；G5 只补到能编译，行为在 G7 的 P1。
- R5（G5）：五个新的拒绝都发生在发命令之前，是「没有发出去」；打断成功之后回合怎么结束不从这次请求的结果推。
- R6（G7、G8）：只做桌面，手机上有意不放，写进各步的总结。
- R7（G7）：`waiting_user` 多了一种来由，Workers 栏和会话头部两处的文字一起改；首页按 `attention` 画，不受影响（直接谈的 Worker 不进「等你处理」，见「只有用户能定的」第 2 条）；`glossary.md` 同一个提交改。

#### 实机走查（直通和打断这一批）

环境和 10a、10b 的一样：`kb/docs/verification-steps.md`「准备」起一套独立的 stack，用 Sonnet，先做 C0；每一步新建一个 Coordinator，在 `$OUT/Y1/` 到 `$OUT/Y5/` 留 `bench show`、`bench export`、`bench worker` 的输出和只读查询的结果。走查完 `stack down`，核对没有残留的进程。下面的 `notes` 是让 Router 开的一个 Worker 的名字；「等它空下来」是 `bench show` 里它的 state 是 `idle`。

**Y1 `@名字`**（验收标准 11）

- **做**。请 Router 开一个 Worker `notes`，让它读 README、回一句读到了什么，然后等着。等它空下来、Router 也回完，记下尝试的次数。`bench say "$CID" "@notes 把 README 的第一段翻成中文回给我"`。
- **核对**。`say` 打印的 entry `to` 是 `notes`。Worker 回完之前尝试的次数没有变。`bench worker` 里那条输入和说的话一个字不差、没有 `origin`。Worker 回完之后 Router 多了一次尝试；导出里那个 batch 的文字带着用户的这句话和 Worker 的回复，`worker.turn_end` 的 `links` 指回这句话。

**Y2 在会话里直接谈，再交回**（验收标准 12、13）

- **做**。接着 Y1 的做法开 `notes`。`bench say "$CID" --to notes --in-session "…"` 连说三轮（每轮等它回完），内容定一件 Router 不知道的事（比如把译文里的某个词统一换成另一个）。过了全局静默和空闲的阈值（`--coordinator-limits` 调到一两分钟）再等一会儿。然后 `bench hand-back "$CID" notes`。
- **核对**。三轮里 Router 的尝试次数没有变；`bench show` 里 `notes` 的 state 是 `waiting_user`、`waitingFor` 是 `conversation`、`directTalk` 是真；Thread 上没有 `worker_idle`、`quiet`。交回之后：`bench worker` 里有一条 `origin` 是 `coordinator_handback` 的输入，文字和 `foundation/11` 的一样；Worker 回了一份总结；Router 多了一次尝试，那个 batch 的文字里有总结、没有那三轮的原话；Router 的回复说得出谈定的那件事；`directTalk` 是假。再点一次交回得到 `coordinator_nothing_to_hand_back`。

**Y3 取消 Question，和混着的回合**（验收标准 12）

- **做**。请 Router 替 `notes` 用 `ask_user` 问一个问题。问题在等的时候 `bench say "$CID" --to notes --in-session "不用等那个问题了，按 A 做"`。之后请 Router 给 `notes` 派一件要跑一会儿的事（`sleep 60` 之后回一句），它在工作时 `bench say "$CID" --to notes --in-session "顺便把结果也写进 notes.md"`。
- **核对**。第一句之后那个 Question 是 `cancelled`、`cancelled_by` 是 `system`，Thread 上有一条 `questions_cancelled`；答题的接口对它回 `question_not_open`。第二句所在的回合结束之后 Router 被叫醒；导出里那个 batch 的那一段有「用户也直接对它说过话」的那一句、没有「顺便把结果…」的原文。

**Y4 打断**（验收标准 16、19）

- **做**。
  1. 请 Router 给 `notes` 派一件 `sleep 120` 的事，告诉 Router 在你下一次开口之前不要管它。它在工作时 `bench interrupt "$CID" notes`。
  2. 它空下来之后马上再 `bench interrupt "$CID" notes` 一次。
  3. 再派一件 `sleep 120` 的事。它在工作时对 Router 说「让 notes 停下手上的事，改成只回一句『收到』」。
  4. 请 `notes` 在后台起一个 `sleep 300`、这一轮先结束。它空下来之后 `bench interrupt "$CID" notes`。
- **核对**。
  1. Thread 上一条 `interrupt_requested`；`bench worker` 里那个回合以被打断结束；Router 的尝试次数没有变。
  2. 得到 `coordinator_worker_not_working`，Thread 上没有多记录。
  3. 导出里 Router 先调了 `interrupt_worker`、拿到结果之后才调 `message_worker`（两次调用不在同一步）；`bench worker` 里被打断的回合在前，「收到」在后面的回合里。Router 没有先打断就发话、或者两个一起调：改提示词，最多三轮。
  4. 得到 `coordinator_worker_not_working`，`message` 写着只剩后台任务。真实的 claude 造不出「只剩后台任务」时记成没验证，这一句靠包的测试。

**Y5 重新启用和到线之后的清零**（验收标准 14、15）

- **做**。
  1. 请 Router 建一个 Task 交给 `notes`、等它交了之后标 `done`，然后归档 `notes`。`bench say "$CID" --to notes --in-session "还在吗"`；再带 `--reactivate` 说一遍，问它「刚才那个 Task 做的是什么」。
  2. 另一个 Coordinator：照 W1 的做法让 `alpha` 连着失败到线（`--coordinator-limits` 把 `workerFailureCap` 调成 2，每次它被 Router 叫回来、工作时 `stack agent kill`）。到线之后请 Router 给它发话；然后 `bench say "$CID2" --to alpha --in-session "接着做"`（`$CID2` 是这个 Coordinator 的 ID）。
- **核对**。
  1. 第一遍得到 `coordinator_worker_archived`。第二遍成功：`bench show` 里 `notes` 是 `active`、会话还是原来那一条（`crd_worker_sessions` 没有多一行）；它答得出那个 Task（上下文还在）；Thread 上有一条 `worker_reactivated`；Router 的尝试次数在它回完之前没有变。归档之前的 Task 不回到它手上这一句靠包的测试（要造出「归档时手上还有没做完的 Task」得有第二个实现者，真实的模型不好稳定地走到）。
  2. Router 的那次 `message_worker` 被拒绝（`worker_failing`）。用户说话之后 `alpha` 回来了，`crd_workers.fail_streak` 是 0；它回完之后请 Router 再给它发话，这一次没有被拒。

#### 桌面 Question 验收记录

2026-12-04，API 83。真实 Sonnet Router、Worker 和独立验证 Worker 走通了提问、从桌面回答、续做并验收的路径，也完成了取消及 End、Reopen 后答题。实测九道题均为单行、以全角问号结尾（D297）。两个回答入口共用草稿。选项点击立即提交并带上已输入的非空白文字，单独提交的文字保留首尾空白和换行。

回答与取消的竞争以及 HTTP `409 question_not_open` 由定向测试覆盖。9a 的其余步骤和第 8 期的完整故事分别按各自判据验收。答题材料、再次提醒、Worker 会话内的精确落点及左栏引用见[后续安排](../../next-up.md#coordinator-后续)。原始验收和定位复验的结果见 [产品 PRD 第 12 节](../../docs/coordinator/prd.md#结构化-question-的桌面实测)。

### 风险与待定

- **`in-project` 的 Router 用整段自己的系统提示词，不带 Claude Code 预设的那一段**。预设里有怎么用内置工具的说明，去掉之后它用得好不好没有实测，验收标准 6 里看；用得不好就改成在预设后面追加。
- **`in-project` 的 Router 在后台起任务**：只读加 Bash 时它仍然可以用 Bash 起一个后台任务。`stray` 兜得住回合，但它起后台任务本身多半是不该做的事，提示词里写不跑耗时的命令、不在后台起任务；走查时看它有没有这样做。
- **`in-project` 的 Router 自己开的回合挡着新的 batch**：这个回合不结束，用户的话就一直排着，而这时没有还开着的尝试，第 10 期的 Router 回合超时管不到它。提示词不让它起后台任务，正常时不会有这种回合；真遇到了，用户可以手动换一条 Router 的会话（第 10 期）。Coordinator 上 Router 的状态这时是空闲的，界面要不要显示它在忙第 12 期定，数据上从它的会话读得出来。
- **自己开的回合刚开始、harness 还没报「在回合里」的那一小段**：batch 可能已经送出，而 harness 把它留到了下一个回合。这个回合后半段调的 Coordinator 工具会记在这个 batch 名下，重送时出现在「已经做了的调用」里。多半无害（它确实做了），不修。
- **reopen 不等旧进程退出**：reopen 之后的几秒里，旧进程迟到的回合结束会照常记下、叫醒 Router，迟到的工具调用也会被收下；同样的事件在 end 期间交到就不记。差别只在一条回复、一次调用上不上 Thread。真要一致，得让会话包的每个事件带上它是第几次启动的、end 时给每条会话记一个界，现在不值得。
- **end 清掉了 Router 那条会话上的额度计划**：reopen 之后 Router「等到几点」还在，但连着撞的次数从头数，最坏多撞一两次才标成要人来管。
- **带附件的话在设备不在线时一直「留着」**，它后面的话也不走，包括用户问「怎么了」的那一句。设备不在线时本来什么都走不了；设备在线而只有写文件一直超时的时候，用户看得到最近一次的错误码和试了几次（`held_detail`），但没有办法放弃这一条。**取消一条留着的话的命令第一版不做**；真卡住了，end 再 reopen 不解决问题，只能等它超时之后被判成送不过去，或者归档那个 Worker。实际遇到再加。
- **「明确送不过去」和「等一等就好」的分法是按错误码定的**：离线、断线、超时、Dispatcher 正在退出算后一种，别的都算前一种。设备的盘满了这类过一会儿可能好的也会被算成明确的，那句话就不送了，用户重发；宁可这样，也不让一句话无限期地挡住后面所有的话。
- **`coordinator_files` 里的字节没有清理**：`dropped` 的、Coordinator 结束之后的都留着；`dropped` 之后用户重发要重新上传，同一个文件会存两份。一句话最多 20 个 16 MiB 的文件，就是 320 MiB，量不一定小。清理和删除 Coordinator 一起做（不在这一版）；第 13 期走查时看一眼实际占了多少。
- **响应丢了之后客户端重发**：带附件的会得到「上传的 ID 不认识」（第一次已经把暂存的搬走了），不带的会记成两句。第一版不给消息加客户端的 ID；界面在不确定时先重读 Thread（第 12 期）。
- **Codex 的 Worker 回合中直通时回复可能不指回那句话**（第 3 期的取舍）。Thread 上那条 `user.message` 还在，只是回复没有标着是回它的。
- **`@名字` 开头的话恰好不是想直通**（比如用户想对 Router 说「@search-api 那边怎么样了」）：会被送给那个 Worker。界面在发出后提示「直接发给了 名字」（`prd.md` 5.5），接口的返回里有 `to`，输错了用户看得到。第一版不加确认。
- **Router 把打断和发话在同一步里一起调**：两个调用到 Server 的先后没有保证，话可能排在打断前面、被它打断。靠工具的说明约束，验收标准 4 里看它是不是一个一个调的。
- **Dispatcher 的 `stop` 接不住启动途中的会话**（第 3 期要改的那一处）没改好的话，end 时刚起来的进程会留下。验收标准 5 里看进程是不是都没了。
- **（直通和打断这一批）它上一轮的记录一直不到时，用户的话也一直被拒**。正常时这个窗口是进程没了之后的几秒。设备库丢了、终局的记录永远不来的那种（KI-158），Router 的话今天就一直被拒，这一批之后用户的话也一样，在那个 Worker 的会话里说不上话。修它是 KI-158 的事（会话包补终局的记录），这一批不绕。
- **（同上）用户在会话里说话的那一下就取消了替它问的 Question，不能撤回**。D248 定的。界面在发送之前不另外确认；取消之后 Thread 上有一条记录，Router 下一批里知道。
- **（同上）直接谈时 Worker 回了，用户不在页面上不会知道**：通知归投递（D249，11b）。这之前它只在 Workers 栏的「等你」一组里。谈完忘了交回时，空闲时钟按下文第 2 条叫醒 Router。
- **（同上）Coordinator end 时还没送到 Worker 的 `@名字` 的话不标 `dropped`**。原方案要标。今天 end 停掉会话时，这些输入由会话包判成没送到，按 `ended` 的 Coordinator 的规矩不上 Thread；reopen 之后 Router 的下一个 batch 里还带着这句参考用的话，而 Worker 没有收到。要等设备离线时说了 `@名字`、没等它上线就 end 才遇得到；真遇到了，Thread 上这句话对应的输入在那个 Worker 的会话里显示成没送到。不值得为它加一条路。
- **（同上）Thread 上的先后和事情发生的先后可能差一两条**：打断之后马上说的话，`seq` 排在被打断的那个回合的记录前面（记录晚到）。指回靠的是输入的 ID，不靠先后，规则不受影响；界面照 `seq` 画。
- **（同上）用户的话和 Router 的话同时到一个 Worker**：两句都送到，谁先到看事务的先后；那个回合是混着的，照常叫醒 Router。Router 这时已经不该给它发话（提示词），不另加锁。
- **（同上）重新启用之后那个 Worker 手上没有 Task**：空闲的提醒里它的 Task 是空的，Router 要它接着做什么得重新交给它。这是 D244 定的方向（不自动回来）；用户在会话里说的话 Router 看不到，所以用户要它接着做原来的 Task 时，得交回或者自己告诉 Router。
- **（同上）设备离线时排着的打断可能落到后一个回合上**。协议的打断只带会话和命令的 ID，不带回合号。设备在线时没有这个问题（设备本地记着打断的是哪个回合，G4 的测试守着它）。设备离线、打断排在 Server 的命令队列里，这期间那个回合在设备上自己结束了，后台任务又带起一个新回合，重连之后这次打断会打在新回合上。要三件事凑在一起，后果是多打断一个回合（Thread 上有「要求打断」的记录，回合记成被打断的，不叫醒 Router）。不为它改协议和会话包；真遇到了再给打断带上回合号。
- **（同上）直接谈时 `advisor` 建的、不做的 Task，Router 不会马上知道**。它调工具建的 Task 在看板上，Router 下一次读 Status 或 Tasks 看得到；但那个回合的记录不送给它（记录里列着这个回合建了哪些 Task），它不会因此被叫醒。用户交回时的总结里会说；不交回的，用户自己告诉 Router。

**只有用户能定的（2026-12-11 已决定）**

1. **`@名字` 和交回也让连着失败的次数清零**。保持现状，人点名要它做事都算。
2. **谈完没交回、人走开了**。`waiting_user` 且来由是 `conversation` 的 Worker 空闲超过 `conversationIdleMs`（默认 30 分钟）后，Thread 记 `conversation_idle` 并叫醒 Router。一段空闲只记一次，用户再说话重新计时。有无 Task 都记。记录只带 Worker、起点和手上的 Task，Router 看状态决定怎么处理，程序不直接提醒用户。
3. **给 Worker 的话带附件**不在这一批（任务的范围）。界面上 Worker 会话的输入框没有附件的入口，Router 的输入框里 `@名字` 开头又带了附件的会被拒绝、文字说明原因。用户定在直通这批发布到 live 之后单独做。
