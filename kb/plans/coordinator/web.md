---
created: 2026-11-30
tags:
  - coordinator
  - web
  - ui
---

# Coordinator 的界面

首页、三栏工作页和只读 Worker 会话先按[第 9 期桌面旅程](first-ui.md)交付。手机、设备页的 Coordinator 进程、D278 的模型设置、D292–D294 的 notes 显示及其它界面能力随相应功能交付，批次见[总计划](index.md)。本文件的依赖和旧期号用来定位原方案。

## PRD

完整界面的需求与验收见以下来源。

- 用户看到什么、能做什么：`kb/docs/coordinator/prd.md` 5.4 到 5.8。
- 每一页画成了什么样：`kb/docs/coordinator/ui/`，一页一份，和两张画布（地址在 `prd.md` 5.4）。界面的细节和 PRD 不一致时以它们为准。
- 验收见 `prd.md` 第 10 节。各交付批次覆盖各自能力，最后用真实项目走完整故事。

界面还在别的会话里改（2026-11-30）。等画布定稿、`ui/README.md`「还没画的」清空或者明确哪些这一版不做之后，再写这一期的 PRD 概要和 Tech Design。

现在已经知道要做的页面：Coordinator 首页（含新建和「高级」）、工作页（左栏、Router 栏、Workers 栏，收起和放大）、Worker 的会话、通知点开后的落点、手机上的三屏，现有导航里到首页的一个入口，和设备页进程列表里 Coordinator 的那一种行（见下）。

### 从第 7 期挪来的

**设备页里 Coordinator 的进程**（D230；用户 2026-12-02 推到这一期）。第 7 期只做了 Server 一侧：`packages/http` 的 `DeviceProcess` 多了可选的 `coordinator`（Coordinator 的 ID 和 `title`、`who` 是 `router` 或 Worker 的名字、会话 ID），和 `session` 有且只有一个；`apps/server/src/domain/monitor.ts` 认出归属；释放、结束对它不通（现有的 404 和 409）；API 79。Web 只收窄到能编译：有 `coordinator` 的行现在不显示。这一期要做的：

- `apps/web/src/features/devices/ProcessPanel.tsx`：有 `coordinator` 的行显示「Coordinator 的名字 · 谁」，不画到 Issue 的链接，也不画「释放」「结束」两个按钮：停它要经 Coordinator。`title` 在 Router 第一次写 Status 之前是空，照首页对没有 `title` 的 Coordinator 的写法。样子跟着现有的行。要不要链到那个 Coordinator 的工作页，写这一期的 Tech Design 时定。
- `apps/web/src/storybook/scenes/devices.ts` 加 Router 和 Worker 各一行这样的假数据，`storybook/fake-server/devices.ts` 跟着给出；设备页的故事加一条。
- 验收（原第 7 期验收标准 10 的界面部分）：设备页的故事里这两行的样子；`pnpm stack` 上真实的一圈跑着时，在设备页上看一眼：Router 和 Worker 各一行，写着 Coordinator 的名字和它是谁，没有两个按钮，不在「没人管的」里。

**默认 Model 留给这一期的两处**（D278，用户 2026-12-02）：

- （2026-12-11：这一处已经由模型选择器交付，`apps/web/src/features/coordinator/Models.tsx` 和 `PUT /api/coordinators/:id/models`，不在「高级」里。下面是原文。）新建的「高级」里加 Router 的 Model（默认 Sonnet），存进 Coordinator 的快照。在这之前 Router 的 Model 是 `apps/server/src/domain/coordinators.ts` 里的常量，是一个已知的缺口。这一处会改 `POST /api/coordinators` 的请求，要加 `API_VERSION`。
- Worker 的默认已经按 role 取账号的默认（执行、Code Review、验证，第 7 期补的）。提示词页上那几个默认要不要写一句「也是 Coordinator 的 Worker 的默认」，写这一期的 Tech Design 时定。

**Task 的 notes**（D292 到 D294，2026-12-03，`kb/docs/coordinator/tech-design-1.md` 第 22 节）。数据是第 11 期 `tasks` 里的 `notes`。界面上三处，画布还没画（`ui/README.md`「还没画的」）：

- 左栏 Task 的第二行：最新一条 note，写明谁写的、多久之前（Router 或做它的 Worker）。
- Task 卡片：notes，最近的在前，每条写谁、几点。
- Worker 的 session 顶部：手上每个没结束的 Task（`doing`、`submitted`）一条小条，最近交给它的在前；状态图标、ID、标题、状态和多久、最新一条 note（不限作者）；点了到左栏的那个 Task。（2026-12-11：小条已经有，剩下的 note 和点击在「直通和打断这一批的界面」的 P4。）
- Workers 列表第二行不单独显示 note（D293）。
- 验收：`prd.md` 第 10 节第 40 条的界面部分。

**没到点的提醒**（D296，2026-12-03，`kb/docs/coordinator/tech-design-1.md` 第 23 节）：中间栏头部下面的信息条，数据是第 11 期的 `reminders`。样子在 `ui/02-work.md`「头部」，画布还没画。验收：`prd.md` 第 10 节第 41 条。

## Tech Design

整份界面的 Tech Design 还没有写（To be determined）。已经写了的只有下面两节：10a 这一批的，和直通、打断这一批的。

### 10a 这一批的界面（2026-12-11）

随 [clocks-and-recovery.md](clocks-and-recovery.md) 的 10a 和 Router 的模式一起交付，是那份 spec 实施步骤的 S9（前端，依赖 S8a）。都是在现有桌面页面上的小改动：不画稿，不过设计审阅，样子跟着旁边已有的行、按钮和说明文字；只做桌面，手机的排版不在这一批。字段都出自全貌（`packages/http/src/coordinators.ts`，S8a 加的那几个），界面不自己拿 token 和缓存去猜。

下面的文字就是要上屏的文字。

**1. 新建时的「高级」**（`features/coordinator/CoordinatorHomePage.tsx` 的项目菜单）

- Router Provider 下面加一个默认收起的「高级」。里面一组单选，标题「Router 能不能读项目」：
  - 「不读项目」（默认）。说明：「Router 只负责安排，要看项目里的东西都交给 Worker。」
  - 「可以读项目」。说明：「Router 可以自己读文件、运行命令来核对，不改代码。每一轮会慢一些、多花一些额度。」
- 选了「可以读项目」而「高级」收着时，标题写成「高级 · Router 可以读项目」：收起来也看得出不是默认。
- 点项目时把选的带上：`onCreate` → `pages/CoordinatorsPage.tsx` 的 `create` → `lib/coordinator-sync.ts` → `lib/api/client.ts` 的 `createCoordinator`，请求体多 `routerMode`（选默认时不带）。
- 文件开头那句「The 「高级」 options of a new Coordinator come with their phase」的注释删掉。`features`（`notify_router`）不在这里：还没有这个功能。

**2. 标题菜单**（`features/coordinator/TitleMenu.tsx`；只在 `open` 的 Coordinator 上，`ended` 的不显示这两样）

- 一行「Router 能不能读项目」，两个选项和新建时一样，值是 `meta.routerMode`，改了调 `PATCH /api/coordinators/:id`。
  - `meta.routerMode` 和 `router.session.mode` 不一样时，下面一行小字：「现在这条会话还是「不读项目」，换一条 Router 会话之后才按新的设置。」（括号里是现在这条会话的那一种）
- 一个按钮「换一条 Router 会话」，下面一行说明：「开一条新会话接着做，它会收到一份到目前为止的简报。Router 开始忘事、答非所问时用。」
  - 点了调 `POST …/router/switch-session`，按返回的 `switched` 在按钮下面写一句，不弹窗：
    - `now`：「已换到新会话，正在接着处理。」
    - `now` 而响应里 `router.switchRequested` 还是真（新会话没开出来，`router.reason` 是 `start_failed`）：「没换成：新会话没有开出来（〈原因〉）。换会话的要求还留着，下一次开出新会话时换过去。」红字。Router 状态条上的「换一条会话再试」得到这种回答时，条上面也显示这一句。两处都只在要求还在时显示：之后自动重试开出了新会话、推送把 `router.switchRequested` 变成假，这句就去掉；请求本身出错的提示一直留着（`lib/coordinator-lifecycle.ts` 的 `switchedWords`）。
    - `next`：「已记下，下一批话会送进新会话。」
    - `none`：「Router 还没开始，第一句话本来就是新会话。」
  - `router.switchRequested` 是真时按钮不可点，文字换成「已要求换会话，下一批话生效」。
  - `next` 的第一次在 Thread 末尾多一条记录 `switch_requested`，画成系统行「你要求换一条 Router 会话」；要求还在、Coordinator 开着、手上的 Thread 读到了末尾、它是最后一条、后面还没有 Router 换会话的记录时接「 · 下一批话生效」（`lib/coordinator-thread.ts` 的 `pendingSwitchRequest`；Worker 换会话不算；换过以后「换一条会话再试」失败、要求又立起来时不写新记录，旧的这一行也不再接）。Router 处理中、已有「排着」的话时点的，这一行画在「排着」下面，是 Thread 的最后一行；排着的话成了一批以后，它在那一批和它前面的「Router 换了一条会话」上面。真的换了以后它下面是「Router 换了一条会话（第 N 条）· 你要求的」。`now`、`none` 不多这一行（走查修复 A2，[router-switch-on-thread.md](../2026-12-14-coordinator-walkthrough-fixes/router-switch-on-thread.md)）。
- 文件开头注释里「The Router's mode, switching its session … come with their phases」去掉这两样。

**3. Router 的状态**（`lib/coordinator-lifecycle.ts` 的 `routerNotice`、`workHeadline`；`features/coordinator/ThreadColumn.tsx` 的 `RouterBar`）

输入框上面那一条：

| 情况 | 标题 | 说明 | 按钮 |
|---|---|---|---|
| `stopped`，没有 `final`，原因是 `uncertain`，还剩自动重试（`autoRetries` 小于 2） | Router 没有回音 | 不确定这批话送到没有。先等一分钟看它的回复，没等到就自动重试。 | 现在重试 |
| `stopped`，没有 `final`，原因是 `uncertain`，自动重试用完（第二次自动重试也没回音，宽限期过了 `router-clock.ts` 直接放弃） | Router 没有回音 | 不确定这批话送到没有。先等一分钟看它的回复；自动重试的 2 次已经用完，没等到就停下来交给你。 | 现在重试 |
| `stopped`，没有 `final`，别的原因 | Router 出错了，马上自动重试 | 〈原因〉。第 N 次，最多 2 次。（N 是 `router.autoRetries` 加一） | 现在重试 |
| `stopped`，有 `final` | Router 停下了，要你处理 | 〈原因〉。程序不再自动重试。（Coordinator 结束之前就停着的，reopen 之后也是这一行，不一定试过两次，所以不写次数） | 重试；换一条会话再试 |
| `waiting` 等额度，`manual`，`reset_unknown` | Router 在等额度，要你处理 | 读不出额度什么时候恢复。恢复之后点重试。 | 重试 |
| 同上，`beyond_horizon` | 同上 | 额度要到〈日期 时间〉才恢复，超过 24 小时，程序不自动等。恢复之后点重试。 | 重试 |
| 同上，`rearm_cap` | 同上 | 已经连着 4 次撞到额度，程序不再自动重试。〈知道时间就写「HH:MM 恢复。」〉确认额度够用之后点重试。 | 重试 |
| 别的 `waiting`（等额度知道几点、等设备、Claude 暂停） | 不变 | 不变 | 不变 |

- 〈原因〉还是 `stopDetail` 给的那一句。`STOP_WORDS` 加一种 `turn_timeout`：「这一轮太久没有结束」。
- `routerNotice` 的参数里 `autoRetries` 是可选的，没有按 0：全貌的 Router 有它，首页拿到的概况（`CoordinatorSummary['router']`，只有 `state`、`reason`、`since`）没有，两处都要能调。「重试」「现在重试」都是今天的 `POST …/router/retry`；「换一条会话再试」调 `POST …/router/switch-session`（Router 停着时它当场换）。
- 头部的状态（`workHeadline`）：Router 在处理、`router.autoRetries` 大于 0 时写「处理中 · 自动重试第 N 次」；`uncertain` 停着时写「没有回音」（先等它的回复，不写「正在重试」）。
- **首页要跟着改**（`lib/coordinator-home.ts`）。Server 把 `attention` 里 Router 的那一项改成按 `routerNeedsUser` 给之后，首页今天写死的两处就不对了：
  - `homeRow` 今天用 `router.state === 'stopped'` 判断 Router 要不要人管，并据此把 `attentionCount` 减一、标红「Router 停下了」。改成看 `row.attention` 里有没有 `kind` 是 `router` 的那一项（它排在最前，不会被 20 条的上限截掉）：
    - 有，Router 是 `stopped`：红色「Router 停下了」，和今天一样。
    - 有，Router 是 `waiting`（等额度要人来管）：红色「Router 在等额度」。
    - 没有（包括程序还在自动重试的 `stopped`）：不标红，不减一，照别的情况画（「等你 N」、在工作、空闲）。
  - `inboxItem` 今天对 Router 的那一项写死标题「Router 停下了」和「〈说明〉。进去点重试」。改成用 `routerNotice(row.router)` 的结果：标题按状态是「Router 停下了」或「Router 在等额度」，第二行就是上表的说明（里面已经写了该点什么），不再拼「进去点重试」。
  - 概况里 Router 的 `reason` 带着 `final` 和 `manualReason`，所以这两处不用别的新字段。

Thread 里的系统记录（`lib/coordinator-thread.ts` 的 `systemWords`）：

- 新的一种 `session_switched`：「Router 换了一条会话（第 N 条）· 〈原因〉」，Worker 的是「〈名字〉换了一条会话（第 N 条）· 〈原因〉」。是谁从内容的 `who` 读（这条记录的 `from` 是 `system`，今天给 Worker 事件加名字的 `named()` 认的是 `workerSession`，用不上），第几条是内容的 `to`。原因的四种写法：`requested`「你要求的」、`tokens`「上下文用得多了」、`cache_expired`「隔得久了，缓存已过期」、`dead`「原来那条会话不能用了」。
- `router_stopped`：今天「Router 的会话没了，已自动重试」那一句是页面按「会话丢了、只重试一次」推出来的（`retriedStops`），10a 之后这个推法不对了。改成：这次停下之后同一个 batch 还有下一次尝试的，写「Router 停下了 · 〈原因〉· 已重试」，不分是程序还是人点的；没有下一次尝试的照今天写。
  - 怎么认「这次停下是哪一次尝试」：今天是拿尝试的 `endedAt` 和这条记录的时间比，差 5 秒以内算一对。「不确定送到没有」的那种，尝试要到一分钟宽限过后重试时才记 `endedAt`，对不上。S5 起这条记录的内容里带 `batch` 和 `attempt`，页面按它找那一块、看它后面还有没有编号更大的尝试；接口给的尝试（`CoordinatorBatchAttempt`）本来就有编号 `n`，页面自己取用的那个形状（`lib/coordinator-thread.ts` 的 `AttemptRef`）把它带上；`packages/http` 里 `router_stopped` 的内容加这两个可选的字段（S8a）。内容里没有这两样的旧记录照今天的办法配。

**4. Worker**（`features/coordinator/WorkersColumn.tsx`；文字规则在 `lib/coordinator-work.ts`）

- 连着失败到线（`failing`）：
  - 列表的第二行（`workerLine`，排在别的出错文字前面）：「连着失败 N 次，已停止自动拉起」。分组还是「出错」。
  - 会话视图的出错说明：「这个 Worker 连着失败了 N 次（最近一次：〈原因〉），程序不会再拉它起来。可以让 Router 另开一个 Worker 接手，再归档它。」这一批没有让它重新开始计数的按钮（那个入口是在它的会话里说话，直通那一批才有），文字不提。（直通那一批加一句，见下一节的 P3。）
- 会话视图在状态下提示换会话规则。能手动换的 `advisor` 有用量时显示已用 token 和已知的百分比，说明直接对话不因用量自动换，可点「换一条会话」。按 `nextInputSwitch` 区分原因。
  - `dead`：「这条会话不能用了。下一条发给它的话会进一条新会话，带着简报。」
  - `requested`：「已要求换会话。下一条发给它的话会进一条新会话，带着简报。」
  - `tokens` 只提示 Router 派活或用户在 Router 栏 `@名字` 时会换。
  - `cache_expired`：「隔得久了，缓存已过期。下一条发给它的话会进一条新会话，带着简报。」
  - `switchRequested` 是真而 `nextInputSwitch` 是空：Server 没有预测下一条输入会换，页面不另猜、不承诺生效。它正在工作时写「已登记换会话的要求，这一轮做完之前不换。」，别的时候写「已登记换会话的要求。」
  - 到线（`failing`）的不说换会话：下一条输入会被拒（`worker_failing`），Server 给的 `nextInputSwitch` 是空，出错说明已经说了怎么办。先要求过再到线的也一样。
- 手动换会话：只有 `advisor`、`active`、还没要求过、没有连着失败到线（`failing`）的 Worker，会话视图的头部有一个按钮「换一条会话」，悬停说明「下一条发给它的话会进一条新会话，带着简报。它正在工作时等这一轮做完。」点了调 `POST …/workers/:name/switch-session`，之后显示上一条的那句话。别的 role 没有这个按钮，也不解释为什么没有。
- 「Worker 会话」的下拉（一个 Worker 有几条会话时已经有）：被换掉的那一条后面写原因，「会话 1 · 已换（上下文用得多了）」，用上面四种原因的写法；归档时结束的不写。
- 会话时间线上带简报的第一条输入（`origin` 是 `coordinator_brief`）：`lib/labels.ts` 的 `SERVER_MESSAGE` 加一项，已送达写「换会话后的第一条输入：简报加当时要送的话」。Coordinator 的另外三种 `origin`（`coordinator_first_input`、`coordinator_router`、`coordinator_batch`）今天也不在这张表里，显示成「Server 代发了一条消息（coordinator_router）」，这一步一起补上：「开这个 Worker 时的第一条输入」「Router 发来的话」「发给 Router 的一批话」。

**5. `in-project` 的 Router**

- 它调内置工具的记录是 `router.call`，内容里 `builtin` 是真（形状定在 [clocks-and-recovery.md](clocks-and-recovery.md)「数据变动」，S8a 写进 `packages/http` 的类型）。在那一块的步骤里和它调 Coordinator 工具的行同样画，文字是工具名加 `args` 的各个值（「Read src/a.ts」「Bash git log --oneline」）。不显示结果，也不做点开看结果。
- 不属于任何 batch 的那些（Router 自己开的回合里的，和回合还在进行、归属还没填的）不在任何一块里。`features/coordinator/ThreadColumn.tsx` 的 `BetweenRow` 今天没有 `router.call` 这一支，会把它当系统记录画成字面的「router.call」；加一支，画成和块里一样的一行。
- Router 配置条（`features/coordinator/RouterConfiguration.tsx`）里加一行「读项目：可以」或「读项目：不读」，是现在这条会话的 `mode`。

**假 Server 和故事**

- `storybook/fake-server/coordinators.ts` 加两个换会话的接口、`PATCH` 的 `routerMode`，`createCoordinator` 收 `routerMode`；`storybook/coordinator/project.ts` 的投影跟着 Server 给新字段（默认值 S8a 已经补了，这一步让它们能变）。
- `pages/CoordinatorPages.stories.tsx` 加四个故事：Router 停下要你处理（`final`）、等额度要你处理、一个到线的 Worker、一个要求过换会话的 `advisor`。`features/coordinator/CoordinatorHomePage.stories.tsx` 加展开「高级」的一个。

**测试**

- 文字规则是纯函数，各加单元测试：`routerNotice` 上表每一行一条，不带 `autoRetries` 调也不出「NaN」；`homeRow` 和 `inboxItem` 在「还在自动重试」「`final`」「等额度要人来管」三种时各一条（数字、颜色、标题）；`retriedStops` 对 `uncertain` 的停下也认得出已重试；`workHeadline` 的自动重试；`systemWords` 的 `session_switched` 四种原因和 `router_stopped` 的两种；`workerLine` 的到线；`serverMessageLine` 的四种 `origin`。
- `apps/web/test/coordinator-fake-contract.test.ts`：假 Server 和 Server 的样本一致。
- 动了 `RouterBar`，在根目录跑一次 `pnpm test:stories`：`coordinator-narrow-desktop` 守着重试按钮在窄桌面上够得着，「换一条会话再试」同样要够得着。
- 实机在 S10（那份 spec「实机走查」的 W8）：每一处一张截图。

### 直通和打断这一批的界面（2026-12-11）

随 [coordinator-interactions.md](coordinator-interactions.md) 的直通和打断这一批交付，是那份 spec 实施步骤的 G7（P1 到 P4：看得到）和 G8（P5 到 P8：做得了），都依赖 G5 的接口（API 98）。和 10a 那一节一样：在现有桌面页面上加，不画稿、不过设计审阅，样子跟着旁边已有的行、按钮和说明文字；只做桌面。上屏的文字出自 `kb/docs/coordinator/prd.md` 5.5、5.6，下面的引号里就是要上屏的文字。

**现状**（2026-12-11 对着代码）

- Worker 的会话（`features/coordinator/WorkersColumn.tsx` 的 `WorkerSession`）是只读的：没有输入框、没有打断、没有交回。头部已经有手上 Task 的小条（`.wd-task`，不能点，最新一条 note 只在悬停时有）。归档的 Worker 没有单独的一支。
- 会话里的输入气泡（`Turn`）只给 `coordinator_brief` 写了说明，别的 `origin` 和没有 `origin` 的都只有文字。
- Router 的输入框（`ThreadColumn.tsx` 的 `Composer`）不认 `@`，整个 `apps/web` 没有候选的弹层；能照着写的是 `features/issue-form/ProjectPicker.tsx` 的列表（`role="listbox"`、`aria-activedescendant`，焦点留在输入框里）和 `components/ui/popover.tsx`。
- Thread（`lib/coordinator-thread.ts`）不读 entry 的 `to`；不认识的系统记录原样写它的名字；一条 `expects` 是空、不在任何 batch 里的 `worker.turn_end` 会被画成字面的「worker.turn_end」。
- Workers 栏的分组里 `waiting_user` 叫「等你回答」，这一行写的是替它问的那个问题；全貌的 `waitingFor` 没有人读。
- 发话的路：`pages/CoordinatorPage.tsx` → `lib/coordinator-sync.ts` 的 `send` → `lib/api/client.ts` 的 `sendCoordinatorMessage`。没有先画上去的气泡，等响应里的 entry；之后粗刷新。草稿（`lib/coordinator-draft.ts`）一个 Coordinator 一份。Worker 会话的 item 走自己的推送（`useTimeline`），不靠粗刷新。

**P1 接口、假 Server、契约**

- `lib/api/client.ts`：`sendCoordinatorMessage` 加第四个参数 `{ to?, via?, reactivate? }`；加 `interruptCoordinatorWorker(id, name)`、`handBackCoordinatorWorker(id, name)`。`lib/coordinator-sync.ts` 加对应的三个命令，和现有的命令走同一条路（把响应里的 entry 放进 Thread 的缓存，再粗刷新）。
- `storybook/fake-server/coordinators.ts` 实现这三处，规则照 spec 的「方案」，够故事用就行：
  - 给 Worker 的话：记一条 `user.message`（`to`、`via`、`opens`），往那个 Worker 的会话里加一条没有 `origin` 的输入；`via` 是 `session` 的把替它问的 `open` 的 Question 取消、记 `questions_cancelled`。
  - 归档的 Worker：不带 `reactivate` 回 409 `coordinator_worker_archived`；带了改回 `active`、记 `worker_reactivated`。
  - 交回：不在直接谈回 409；否则记 `handed_back`、加一条 `origin` 是 `coordinator_handback` 的输入。
  - 打断：在工作的把那个回合记成被打断的、记 `interrupt_requested`；否则回 409。
- `storybook/coordinator/project.ts`：`observedState` 给 `conversation`；Worker 的观测给 `directTalk`（最近一条给它的输入是会话里说的话）、`interruptible`（在工作）。
- `test/coordinator-fake-contract.test.ts` 加这一批的样本（Server 那一头在 `apps/server/test/coordinator-api.test.ts`）：三种拒绝的错误码、全貌的三个字段、`user.message` 的 `via`。

**P2 Thread**（`lib/coordinator-thread.ts`、`ThreadColumn.tsx`）

- 直接谈不逐条画（`prd.md` 5.5）。`threadView` 里：
  - `via` 是 `session` 的 `user.message`：带 `opens` 的画成一行系统记录的样子，「你开始和〈名字〉直接谈」，后面一个链接「看这段对话」，点了打开它的会话；不带的不画。
  - `expects` 是空的 `worker.turn_end`：不画（今天会画成字面的「worker.turn_end」）。
  - 这两种不算进 `countWords` 的「用户消息」「Worker 消息」。
- `@名字` 的话（`to` 是一个 Worker、`via` 不是 `session`）：照常是一个气泡（`Said`），气泡下方加一行「直接发给了〈名字〉」，名字点了打开它的会话（现有的 `WorkerRef`）。给 Router 的话不标。
- 直接谈超过空闲阈值时，`conversation_idle` 在 Thread 画成时钟系统记录「〈名字〉 等你继续直接谈，已空闲 N 分钟」。
- `systemWords` 加四种：
  - `handed_back`：「你把〈名字〉交回了 Router」
  - `worker_reactivated`：「你重新启用了〈名字〉」
  - `interrupt_requested`：「你请求打断〈名字〉」（2026-12-11 审阅 B 的 B3 改：记的是请求，回合可能抢在打断之前正常结束；结果在 Worker 会话里那个回合结束的地方）
  - `questions_cancelled`：「你直接对〈名字〉说了话，替它问的 Q3、Q4 已取消」
- 混着的回合（`userTalked`）在块里照常是一行，不另外标。

**P3 Workers 栏**（`lib/coordinator-work.ts`、`WorkersColumn.tsx`）

- 分组的名字「等你回答」改成「等你」（`prd.md` 5.6 的叫法；这一组现在有两种）。中间栏的「等你回答」条不动。
- `workerLine`：`waiting_user` 而 `waitingFor` 是 `conversation` 的，第二行写「你在和它直接谈，还没交回」，排在「替它问的问题」那一条后面（两种都有时全貌给的是 `question`，写问题）。右端照常是等了多久。
- 会话头部状态那一行（`stateWords`）：今天它直接拿分组的名字，改完组名之后要按 `waitingFor` 分开写，不跟着组名变：`question` 的还是「等你回答」，`conversation` 的写「等你接着说，或者交回 Router」。
- 连着失败到线的出错说明（10a 那一节第 4 条）后面加一句：「在下面对它说话，它会重新开始。」

**P4 会话里的气泡和手上 Task 的小条**（`WorkersColumn.tsx` 的 `Turn`、头部；`lib/labels.ts`）

- 没有 `origin` 的输入：气泡下方标「你直接说的」（`@名字` 和在这里说的都是）。
- `SERVER_MESSAGE` 加 `coordinator_handback`：「交回时程序发的」。`Turn` 今天只在 `origin` 是 `coordinator_brief` 时画这一行说明（`WorkersColumn.tsx` 里写死的条件），放宽到 `coordinator_handback`；别的 `origin` 照旧不画。
- 手上 Task 的小条（D294）补完两处：
  - 最新一条 note 直接显示在小条的第二行，「〈谁〉· 〈多久之前〉· 〈note 的第一行〉」，不再只放在悬停里；没有 note 的没有第二行。
  - 小条可以点：左栏滚到那个 Task、闪一下。照 Flag 现有的做法（`?flag=` 和 `focusFlag`）加 `?task=`（`app/paths.ts`、`pages/CoordinatorPage.tsx`、`LeftColumn.tsx`）。
  - 「最近交给它的在最前」不做：接口里 Task 只有做它的 Worker 的名字、没有交给它的时间，先照 Task 的编号排（今天的顺序）。

**P5 在 Worker 的会话里说话**（新的 `features/coordinator/WorkerComposer.tsx`，放在 `WorkerSession` 的底部）

- 一个输入框，`aria-label` 是「对〈名字〉说」，空着时的提示「直接对〈名字〉说。这段对话 Router 看不到」。回车发送（现有的 `submits()`），没有附件的入口，没有「Autopilot」那一行。它在工作时也能发。
- Coordinator 是 `ended` 时没有输入框。答题面板开着时输入框让给面板。
- 草稿按（Coordinator，Worker）各一份（`lib/coordinator-draft.ts` 的键加上 Worker 的名字）。发送成功清掉；失败留着，下面写原因。
- 发送：`send(id, text, [], { to: 名字, via: 'session' })`。成功之后不自己画气泡，等会话的推送把输入带来（和 Router 的输入框一样）。
- 有替它问的 `open` 的 Question 时，输入框下面一行小字：「在这里说话会取消替它问的 N 个问题（Q3、Q4）。要回答就点上面的问题。」不另外确认（D248）。
- **归档的 Worker**：输入框还在，空着时的提示换成「〈名字〉已归档。在这里说话会重新启用它」。按发送时不直接发，输入框上面出一行确认：「重新启用〈名字〉并发送这句话？原来交给它的 Task 不会自动回来。」两个按钮「重新启用它并发送」「取消」。确认了带 `reactivate: true` 发。不弹窗。
- 被拒绝时的文字（`lib/coordinator-error.ts` 的 `errorWords`）：
  - `coordinator_worker_settling`：「它上一轮的记录还没到齐，过几秒再发。」
  - `coordinator_worker_archived`：「它已经归档了。到它的会话里说话可以重新启用它。」
  - ~~`coordinator_attachments_to_worker`~~：API 101 起没有这个拒绝（见下一节「给 Worker 的话带附件」）。
  - `coordinator_worker_not_working`：「它现在没有可以打断的回合。」
  - `coordinator_nothing_to_hand_back`：「现在没有要交回的对话。」

**P6 状态行和交回**（`WorkerSession` 的头部，状态那一行下面）

- `directTalk` 是真：一行「你在和它直接谈，Router 看不到这段对话」，后面跟着按钮「交回 Router」。按钮的悬停说明：「让〈名字〉把你们谈定的事总结给 Router，Router 照这份总结接着往下走。对话本身不会发给 Router。」
- 点了调交回的命令；请求在路上时按钮不可点；被拒绝的在这一行下面写原因。
- 交回之后（`directTalk` 是假，而会话里最后一个没结束的回合有一条 `origin` 是 `coordinator_handback` 的输入）：这一行换成「已交回，正在给 Router 写总结」，没有按钮。那个回合结束之后这一行去掉。从会话的 item 推，和气泡是同一个来源，不另记状态。交回时原来的会话是死的：那段话跟在简报后面，新会话的第一条输入 `origin` 是 `coordinator_brief`，这一行认不出来、不显示，只看得到它在工作（气泡的说明是「换会话后的第一条输入：简报加当时要送的话」）。有意不为它另找依据，走查时遇到不算缺陷。
- 之后用户再说一句，`directTalk` 又是真，回到第一种。

**P7 打断**（`WorkerComposer` 那一行的右端）

- `interruptible` 是真时出一个按钮「打断」，悬停说明：「让它停下正在进行的这一轮。Router 下一批会知道，不会因此被叫醒。」不是真的时候不出（没在工作、只剩后台任务、归档了）。
- 点了调打断的命令；请求在路上时不可点；被拒绝的在输入框下面写原因。不确认：被打断的回合不丢东西，它已经做的都在会话里。

**P8 Router 输入框的 `@名字`**（`ThreadColumn.tsx` 的 `Composer`）

- 候选：文字的**开头**是 `@` 加半个名字、光标在这一段里时，输入框上方出一个列表，列着名字以它开头的 `active` 的 Worker（名字、role）。上下键选，回车或 Tab 填进去（把这一段换成 `@名字` 加一个空格），Esc 关掉；列表开着时回车是选，不是发送。只认开头：话中间的 `@` 不出候选，因为只有开头的才是直通。照 `ProjectPicker` 的列表写（焦点不离开输入框），弹层用 `components/ui/popover.tsx`。
  - 「这一段是不是在开头、取到了哪几个字」是一个纯函数（`lib/coordinator-mention.ts` 的 `mentionQuery(text, caret)`）。它只管候选什么时候出；这句话发给谁由 Server 定（spec「直通」），页面不自己判断。
- 输入框里不另外标发给谁。
- 发出后响应里 entry 的 `to` 是一个 Worker：输入框下面一行「直接发给了〈名字〉。Router 下一批会看到这句话」。用户再打字或者再发一句就去掉，不用计时器。
- 带着附件又以 `@名字` 开头：API 101 起照常发出，附件跟着话给那个 Worker（下一节）。

**故事**（`pages/CoordinatorPages.stories.tsx`）

- G7：`DirectTalkOnThread`（Thread 上的「开始直接谈」、交回、重新启用、打断、取消 Question 几行，和 `@名字` 的气泡）、`TalkingWorker`（Workers 栏的「等你」和会话头部、气泡的两种说明「你直接说的」「交回时程序发的」、带 note 的 Task 小条）。
- G8：`TalkAndHandBack`（在会话里说两句、点交回，状态行的三种样子）、`ReactivateWorker`（归档的 Worker 的确认）、`InterruptWorker`、`MentionWorker`（候选、发出后的提示）、`TalkRefused`（`coordinator_worker_settling`，草稿还在）。

**测试**

- 文字和规则是纯函数，各加单元测试：`threadView` 对直接谈的 entry（带和不带 `opens`、`expects` 空的回合、计数里不算）和 `@名字` 的气泡；`systemWords` 的四种；`workerLine`、`stateWords` 的 `conversation`；到线的说明多的那一句；`serverMessageLine` 的 `coordinator_handback` 和没有 `origin` 的；`errorWords` 的五种；`mentionQuery`（几个例子，加一条固定种子的 property test：任意文字和光标位置，只在光标落在开头的 `@` 那一段里时给出结果，给出的字就是那一段去掉 `@`）；状态行的三种（`directTalk`、交回的回合没结束、都不是）；`stateWords` 的 `question` 还是「等你回答」。
- `test/coordinator-fake-contract.test.ts`：假 Server 和 Server 的样本一致。
- 故事里的交互（G8 的五个）用 play 函数走一遍，根目录跑一次 `pnpm test:stories`。`test/coordinator-narrow-desktop` 加一条：窄桌面上「交回 Router」和「打断」够得着。新加的浏览器测试登记进 `kb/docs/storybook.md`。
- 完成标准。G7：上面的单元测试和契约测试过，两个故事各一张截图（浅色）。G8：五个故事的 play 过、`pnpm test:stories` 过，每个入口一张截图。截图放进任务的 scratch 目录的 `screenshots/`。实机在 G9（spec「实机走查」）：同一套 stack 的页面上每个入口各点一次。

**这一批不做的**

- 回复下方的「在 Thread 里看」、头部的 ⋯、输入框一行展开成两行的动效（`prd.md` 5.6）：和这一批的功能无关，留给整份界面。
- Worker 会话输入框的附件：给 Worker 的话带附件不在这一批，之后补在下一节。
- 手机上的排版。

### 给 Worker 的话带附件（2026-12-11）

用户 2026-12-11 要做（直通发到 live 之后）。接口是 API 101（`kb/docs/server-api.md` 的 `POST /api/coordinators/:id/messages` 和读模型的 `placement.held`），后端在 `coordinator-interactions.md` 的附件一节。这里只有页面，和上一节一样只做桌面、不画稿，没写到的选改动最小的做法。

- **控件沿用 Router 输入框的**：粘贴、拖进文字里（占位符放在光标处）、输入框下面一行的「添加附件」，文字下面的附件方块和「附件上传中，传完才能发」「有附件上传失败：重试或删掉之后才能发」。这一套从 `ThreadColumn.tsx` 的 `Composer` 抽成 `features/coordinator/composer-files.tsx` 的 `useComposerFiles`，两个输入框共用，不另做一套。
- **Worker 会话的输入框**（`WorkerComposer.tsx`）：草稿还是按（Coordinator，Worker）各一份，附件也存在这份草稿里（`lib/coordinator-draft.ts`，刷新前交接照旧带着已经传好的）。附件都传完才能发，只有附件、文字是空的也能发。「添加附件」在输入框下面那一行的右边，「打断」在它右边；那一行没有别的东西时也在。
- **归档的 Worker**：确认那一行照旧，原稿和附件在确认、取消、被拒的时候都留在草稿里；确认后带 `reactivate: true` 和上传 ID 原样重发。确认在等着时又加了附件、还没传完，「重新启用它并发送」不能点。
- **发出之后**：页面照旧不自己画气泡，等会话的推送把输入带来（Worker 收到的样子，附件写成设备上的路径）。还没进会话的话（`placement.held` 是 `attachments` 或 `worker`）和没送出的话（`dropped`）在那个 Worker **当前会话**的底部画成气泡，样子和 Thread 上用户的话一样（附件方块在气泡下面），下面一行写 `heldWords` 的说法：「附件还在送」（重试时写第几次、为什么）、「正在等待送入 Worker 会话」、「没送出：…」（红）。没送出的只挂到之后又有一句送进去为止（`lib/coordinator-talk.ts` 的 `unsentTalk`）。会话里说的和 `@名字` 的都算。看以前的会话时不画。
- **Thread**：`@名字` 的话本来就是气泡，下面照旧写 `heldWords`。在会话里说的话不逐条画，只有开始直接谈那一行；那句话还在送或没送出时，这一行「看这段对话」后面写同样的说法。会话里后来的话送不出去的，Thread 上已经有 `attachment_delivery_failed` 那一行（「…没能放到设备上，带着它的那句话没有送出」），不另加。
- **Router 输入框的 `@名字`**：带附件不再被拒，没有别的改动。
- 故事：`TalkWithFiles`（带附件说话、只发附件）、`ReactivateWithFiles`（取消和被拒后都留着、确认后带着发）、`MentionWithFiles`、`UnsentTalk`（三种状态在 Thread 和会话底部）。假 Server 的写入记录多 `files`（上传的文件名），只在带了附件时有。

勘察到的现状，写的时候用得上（第 9 期之前记的，Worker 会话的部分以上面两节的「现状」为准）：Web 的会话面板和输入框的 props 是 Issue，不能直接用；能单独用的是 session item 的 `Entry` 组件、`lib/timeline.ts`、`lib/turns.ts`。附件上传的接口不带 Issue，可以复用。Storybook 的假 Server 要跟着 `ApiClient` 加方法。`prd.md` 5.4 定了视觉不沿用 `apps/web` 现有的样式。
