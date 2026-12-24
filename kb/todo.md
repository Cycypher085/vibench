## 新需求（新的在上）

- [ ] 2026-12-18 **用一台 Linux 当子设备，测多平台**（要单独规划）
  - 用户原话：「我们自己暂时用不上子设备，之后准备找个 linux 作为子设备，更利于测试多平台功能」。原来的 macOS 子设备已按 D48 解除，改成单独的主机，发布前在它上面装新版做验证。
  - 现状：子设备链路只支持 macOS arm64。下载入口只有 `darwin-arm64`，子设备安装脚本和 Dispatcher 的 `service install` 只会 `launchctl`，发布包只编 `darwin-arm64`。协议的 hello 已报 `os`、`arch`，但没有按它分支。要做的事见 [onboarding 二期](plans/2026-12-17-onboarding/permissions.md)「机器」。
  - 2026-12-22 补：按平台出包的部分在 [设备包方案](plans/2026-12-22-device-pack.md)（#175）：Linux 能作为设备接入、自动升级，发布流程会出 Linux 的程序，2026-12-23 都已合入，等第一个带它的稳定版。真实的 Agent 会话没有在 Linux 上跑过。没有长期接入的 Linux 设备，这一条要的多平台测试还没有做；设备侧代码的平台清点在 [笔记](notes/2026-12-22-linux-device-inventory.md)。

- [ ] 2026-12-16 **把旧版的一部分功能迁到新版，先做设备页**（等新旧界面分开之后）
  - 用户原话：「不过要记住，这些东西之后一部分功能都要迁移到新版，在新版增加对应的页面，例如添加设备和查看设备的页面。这个是新版也需要的。」
  - 背景：新旧界面分开后，设备、Agents、提示词、herdr 和 Issue 的搜索都只在旧版（Signal Box，`/v1`）。
  - 建议的顺序：设备、Agents（含 Claude API Key）、Issue 的搜索和手机上的 Issue、提示词、herdr。理由和预留的地址见 [plan](plans/2026-12-16-ui-split.md#以后迁到新版的功能)。

- [ ] 2026-12-16 **让 Coordinator 和 Worker 能用 Claude API Key**（先想清楚用户怎么选）
  - 用户原话：「以后我们得再想一下，怎么样让用户能够去用到 API、Claude API 的 key 去使用 Router 或者 Worker。现在的话就先把这个功能隐藏掉。」
  - 为什么先隐藏：开工面板里的「Router Provider」（Claude 订阅 / Claude API）让用户困惑；以后 Router 换成非 Claude 的模型，这个选项也就用不了。功能已经做好，留着，需要时再开启。
  - 现状：只有 Router 能选 Provider，Worker 还不能。开工请求里的 `provider` 已经支持，Key 在 Agents 页配置。选择的入口有两处，都已隐藏：开工面板（`apps/web/src/features/deck/StartOptions.tsx`）和手机首页的「新建 Coordinator」菜单（`apps/web/src/features/coordinator/CoordinatorHomePage.tsx`）。开关是 `apps/web/src/lib/deck-composer.ts` 的 `COORDINATOR_PROVIDER_CHOICE`，改成 `true` 两处一起出现。重新开启时，缺 API Key 的提示要再有一个故事，原来的是 `DeckPage.stories.tsx` 的 `RouterKeyMissing`（`a85f44ae`）。

- [ ] 2026-12-15 **置顶 Worker、给 Worker 设颜色，面包屑显示 Context 占用、点名字看它的信息**（先做设计）
  - 最新的补充说明 （维护者）：我想了一下，不能只显示 Context，还是要把模型、Effort 和 Context 一起显示。因此这个信息放到哪里就值得斟酌了。 考虑到对话框那里都是各种操作的按钮，那我们干脆就把这个信息单独占一行展示，因为它没有办法直接显示在 Worker 的名字后面了。至于它是放到面包屑的下面，还是应该放到对话框的周围，这个就交给你设计的时候去做决策。
  - 目的：有些 Worker 是常驻的（例如专门讨论新功能的 `new-feature-discussion`），用户经常要直接点进去谈。现在 Workers 列表只按状态分组，它的位置随状态变，每次都要找。进了会话，名字、模型、状态这些都在会话最顶部，对话一长就要翻到头才看得到。
  - 用户要的：
    1. 置顶（Pin）：置顶的 Worker 在 Workers 列表里单独成一组，放在最上面。
    2. 颜色：能方便地改 Worker 的颜色或标题颜色。
    3. 信息：进入 Worker 会话后，点顶部面包屑里的 Worker 名字，就能改颜色、看它的信息，不用翻到会话最顶部。
    4. Context 占用：面包屑里除了名字，直接显示这个 Worker 当前的 Context 百分比，这是最重要的信息。点开的信息里也有它，并写明用到多少会自动换会话。
    5. 「交回 Router」：桌面上它在会话最顶部，对话一长就点不到。移到会话底部、输入框上方，和手机一致。
       - 2026-12-16 已完成「交回移到输入框上方」（T13）。
  - 已定（2026-12-15 用户）：
    - 颜色用在列表、面包屑、Thread 里提到它的名字和 Artifacts 的分组。Thread 里的名字因此不再统一是蓝色，靠下划线看出能点。
    - 颜色从一组调好的里面选，不做任意取色；深浅主题都看得清，避开琥珀（等你）和红（出错），状态图标不跟着变色。
    - 归档就取消置顶：归档的 Worker 只在「已归档」里，重新启用后也不回到置顶组，要置顶得再手动点一次。置顶只影响用户看到的列表，不阻止 Router 归档它。
    - 面包屑的 Context 占用、点开的信息和「交回 Router」移位放在一起做，不单独先做「交回 Router」。
  - 完成标准：置顶的 Worker 不论什么状态都在最上面那一组，状态照样看得出，也不在下面的状态组里重复出现；能取消置顶，取消后回到原来的分组；颜色能改、能恢复默认，浅色和深色主题下都看得清；会话滚到任何位置，点面包屑里的名字都能改颜色和看信息；不点开就看得到 Context 百分比，回合结束后会更新；点开后看得到占用、自动换会话的阈值和什么情况下会换，不会自动换的 Worker 也写明；显示的阈值和程序实际用的一致；桌面上会话滚到任何位置都能直接点「交回 Router」，也看得到 Worker 的状态；置顶的 Worker 归档再重新启用后，不在置顶组；刷新页面或换到手机上，置顶和颜色都还在。
  - 设计时要定：
    - 具体给哪几种颜色；颜色只上在名字的文字上，还是另加色点、底色。
    - 置顶的入口：列表的行上、面包屑的弹层里，还是都有；手机没有悬停，怎么操作。几个置顶的怎么排序。
    - 弹层里放哪些信息：角色、Agent / Model / Effort、目录、状态和多久、手上的 Task、第几条会话。会话切换、「换一条会话」要不要也放进来；会话最顶部原来的那一块还留多少。
    - Context 百分比快到阈值时要不要变样；还没有读数、或在看以前的会话时，面包屑里显示什么。
    - 阈值怎么写才好懂：程序按 token 数比较，面包屑显示的是占整个窗口的百分比，两种都写还是换算成一种。
  - 现状：`apps/web/src/features/coordinator/WorkersColumn.tsx`（列表、面包屑和会话顶部都在这里，面包屑里的名字现在不能点）、`apps/web/src/lib/coordinator-work.ts` 的 `workerGroups`。手机上状态固定在会话上方，「交回 Router」固定在输入框上方；桌面上两样都在滚动的内容里，照手机的位置改。[Workers 栏的设计](docs/coordinator/ui/03-workers.md)里本来有一个 ⋯ 菜单放 Agent、Model、Context、目录、分支，还没做，这次的弹层可以代替它。Context 占用页面已经拿得到，阈值还没有给页面；它能在 Server 的配置里改，所以要由接口给，不在页面里写死。置顶和颜色没有地方存，初步看要在 Coordinator 的 Worker 记录上加字段、加接口（加 `API_VERSION`）。「Worker 工具调用过程」和「长消息折叠」两个设计选定后也会改 `WorkersColumn.tsx`，实施时排好先后。
  - 自动换会话的规则（2026-12-15 查代码，`packages/coordinator/src/workers/sessions.ts` 的 `switchForInput`；含当时还没提交的 T6 改动，实施前再核对）：
    - 只有 `advisor` 会因为用量换会话，别的角色（执行、设计、验证等）不会，只在会话坏了、恢复不了时换。
    - 用量阈值是 30 万 token 和窗口的 60% 里较小的一个：窗口 100 万时是 30 万（30%），窗口 20 万时是 12 万（60%）。超过之后，Router 下一次给它派活或用户在 Router 栏 `@` 它时才换；用户在它的会话里直接谈，不会因为用量换。
    - 另有一条：提示词缓存已过期、占用又超过 3 万 token 时，下一条输入就会换，直接谈也一样。
    - T6 在会话顶部加了一行用量提示（`workerSwitchNote`），做弹层时和它合并，不要两处各说一遍。

- [ ] 2026-12-15 **Coordinator 左栏的 Artifacts 按 Worker 分组显示**（先做设计）
  - 目的：Coordinator 工作久了，左栏仍然看得清谁交了什么。现在每个文件占一条（两行），一个 Worker 交 6 张不同的截图就是 6 条，总数很容易过十；Worker 的名字只是每条下面的小字，没有分组。现有的折叠只合并同一个 Worker 重复交的同一个文件，帮不上这种情况。
  - 用户建议的方案：
    1. 分组：一个 Worker 交的 Artifact 是一组，在左栏显示成一条，写明是哪个 Worker、有哪几个编号。
    2. 预览：点这一条，在浮窗里看这一组的内容。
    3. 归档：Worker 归档后，它的那一组默认隐藏，需要时可以展开查看。
    4. 限高：Artifacts 这一节有最大高度，超出的在节内滚动。
  - 已定（2026-12-15 用户）：一个 Worker 在左栏始终只有一条，不按回合拆开；点进浮窗后，里面按回合（turn）分组列出，类似 Finder 的分组：每组一个小标题，下面是这一回合交的文件。
  - 完成标准：一个 Worker 不论交多少个，左栏默认只占一条；浮窗里看得出哪些是同一回合交的；从这一条能打开组里的每一个 Artifact；归档的 Worker 的 Artifact 默认不出现，但能找到并打开；Artifact 再多，这一节也不会无限变长；Thread 回复下面的标签、答题面板的「参考文件」、文字里的 `A3` 照常能打开，包括已归档 Worker 的。
  - 设计时要定：
    - 编号很多时这一条怎么写（例如 A6–A11，不连续的怎么办），要不要带数量、最近提交时间和标题。
    - 浮窗里分组清单和文件预览怎么摆（并排，还是先清单、点了再看），和现有查看器（已经支持在一组里左右切换）怎么结合；手机上怎么放。
    - 回合的小标题写什么（时间、第几回合、交了几个），新的回合在上还是在下；Worker 换过会话时怎么区分；没有回合信息的放在哪里。
    - 现在的「按时间 / 按类型」还要不要；同一文件在几个回合里各交过一次时怎么显示。
    - 归档的各组收在哪里（例如底部一行「已归档的 Worker · N」）；小标题的总数算不算它们。
    - 手机的「全局」页用的是同一个左栏，节内滚动会不会和「滑到底再上滑关闭」的手势冲突。
  - 现状：`apps/web/src/features/coordinator/Artifacts.tsx`、`apps/web/src/lib/coordinator-artifacts.ts`；这次会改掉[原来的设计](plans/coordinator/artifacts-ui.md)第 1 处。页面已经有每个 Artifact 的 Worker 名字、第几条会话（`sessionNumber`）、回合（`turn`）和 Worker 是否归档，初步看只改 Web，不用改接口。

- [x] 2026-12-15 **在 Router 栏回复某一条消息**：2026-12-22 做完，见 [pointed-messages.md](plans/2026-12-21-worker-questions-and-artifact-loop/pointed-messages.md)
  - 目的：Router 推进一段时间后，上面会累积好几条消息，其中有些需要用户提问或确认，但没有做成 Question。现在只能在输入框里直接发一句话，Router 要自己猜说的是哪一条。
  - 要做的：消息上有「回复」按钮，点了之后写的话明确针对那一条；发出后，用户看得出这句话回复的是哪条，Router 也明确知道是哪条。
  - 已定（2026-12-15 用户）：Router 给用户的回复和 Thread 里 Worker 返回的消息都能回复；不论回复哪一种，都发给 Router，由它决定要不要转给 Worker。想直接找 Worker 仍用 `@名字`。
  - 完成标准：两种消息都能回复；隔了很多条之后仍能回复较早的一条；发送前看得到正在回复哪条，并且能取消；发出的消息上能看到并跳回原消息；Router 收到的内容里有原消息的明确指向；不点「回复」时，直接发消息和现在一样。
  - 设计时要定：
    - Worker 的消息在 Thread 里是一行摘要，点了进它的会话；「回复」怎么和这个点击并存。
    - 能不能只针对消息里的一段（选中文字再回复），还是只到整条。
    - 按钮放在哪里、什么时候出现，输入框上怎么显示正在回复的消息，手机上怎么操作。
    - 给 Router 的是原消息的编号、摘录还是全文：它换过会话后，可能已经不记得原文。
  - 底层的初步判断（未验证，设计时再定）：Thread 的每条记录已经有编号（`E:序号`），Router 也能按编号读原文；但用户发消息的接口没有「回复哪一条」这一项。要改发消息的接口（加 `API_VERSION`）、Coordinator 包里消息的记录和发给 Router 的文字（先读 `kb/docs/agent-messages.md`），以及 Web 的 Thread 和输入框。用户写的话仍然原样发送，指向另外带上。

## Urgent

- [x] 2026-11-20 coordinator 执行 kb/plans/2026-11-20-turn-reports/
- [ ] 2026-11-20 将 kb/notes/2026-11-20-plan-directory-upload.md 用 fable 讨论清楚做成正式 plan
- [ ] 2026-11-18 review kb/notes/2026-11-18-verification-article-product-ideas.md

## 看板

- [x] Agent 完成后提交验证材料（报告、截图等附件），然后自动进入 In Review。（2026-10-25 由 [Agent 验证 spec](plans/2026-10-23-session-naming-and-acceptance/agent-acceptance.md) 完成）
- [ ] 自动返工加次数上限：验证不通过后自动开返工会话，返工完自动再申请验证，循环到设定的次数为止（M3 有意不做）。
- [ ] 以后可能加与发布相关的类别。

## 会话

- [ ] 额度重置后的自动继续消息带上 `origin: auto-continuation` 传给 claude——在终端 `claude --resume` 打开时，这条消息就不会显示成用户敲的；要改协议的 `session.send`（[调研](notes/2026-10-20-usage-limit-auto-continue.md)）
- [ ] 要能配置 Claude Agent SDK 加载的 skill 列表，把一些关掉（例如 herdr）——Vibench 本身就是 agent harness，要开新会话应该经 Vibench 自己的 CLI；会话里用 herdr 开 tab，工作就脱离了 Vibench 的跟踪（验证会话照全局 CLAUDE.md 的 context 规则可能这么做）。相关：[Claude 运行方式](plans/2026-11-03-claude-runtime-settings.md)

## Worktree

- [ ] worktree 初始化阶段：worktree Issue 有一个初始化流程，作为一个阶段，由 Agent 从主目录下已有的文件和代码逻辑里分析出启动开发环境需要哪些东西，做成一份配置文件（把主项目下的哪些文件复制过去、运行哪些脚本），之后按它初始化 worktree。代替 Worktrunk 的 hook，这一版不用 wt，环境由 Agent 自己准备；等阶段重构时做（[plan](plans/2026-10-22-worktree-issues.md)、[阶段草案](notes/phases-draft.md)）
- [ ] 手机 Issue 页加「确认通过」「取消」入口，复用 Workbench 的结束确认（含 worktree 未合并提醒）——手机上现在结束不了 Issue，worktree Issue 的未合并提醒只在 Workbench 出现（总结（私有归档 2026-10-23-worktree-issues.md））
- [x] 同一个项目的合并排队，一次只跑一条合并会话：同时合并会在项目目录上碰到 `index.lock`，目标分支也会被别的合并改动；To Merge 上线后先尽量不同时合并（[To Merge plan](plans/2026-11-08-to-merge.md)）——#41 自动排队做了：合并占项目目录，被占用时排队，打开自动合并的 Issue 确认通过后自动排队（[plan](plans/2026-11-09-auto-queue.md)）

## Issue

- [ ] Issue 文字里的 `#N` 引用：写描述时输入 `#` 后可以按标题搜索同项目的 Issue，选中后插入它的序号；显示时把 `#N` 变成指向那个 Issue 的链接——引用别的 Issue 时不用去查序号，看的人也能直接点开。要等 Issue 有了项目内序号才能做，那时实现起来也比较复杂，先不做
- [x] 理顺 Issue 条目和批次的命名：「一批」现在有 submission（表）、`round`（列）、`VerificationBatch`（HTTP）、「记录 / 版本 N」（页面）、批次（glossary）好几个名字；`verification_submissions` 和 `VerificationBatch` 也装 Code Review 却没有 kind；证据文件在 HTTP 里叫 `ArtifactRef`，`packages/http/src/verification.ts` 开头的注释还是 Reporter 之前「按名字累加的 artifact」的说法。在 glossary 里给条目 / 版本 / 文件、批次、回报、动态各定一个叫法，再改代码和注释（2026-11-09 讨论 To Merge 读命令时发现）

## 安装

- [ ] 安装版的 onboarding：装好后先确认这台机器上各家 Agent（Claude、Codex）是否装好、登录，再按接入情况统一调整各个 Agent 的默认模型和提示词（Agents 页、提示词页），走完保证能用。起因：Orbit 只登录了 Codex，Codex Issue 结束后的 Reporter 会话沿用全局默认的 Claude，以 `exitCode 1` 结束、没有回报。之后单独设计。（2026-11-14 P3a 补测时用户提出，见 `tmp/2026-11-13-release-install/ri-p3-accept2.md`「发现」第 1 条）
- [ ] 安装版的隐私授权：主动提示用户去点授权框（setup 等授权、设备检查加授权条目），先在 Orbit 真机实测——要多机联动、有人在屏幕前，现在没条件；六个点待定，见 [plan](plans/2026-11-16-privacy-consent-prompts.md)（2026-11-16 由 KI-123 转来，前期盘点已做）

## 命令行客户端

- [ ] 账号页列出待批准的登录申请，允许拒绝：现在只能凭验证码去批，名额（5 个）占满时 `login` 会在 10 分钟内一直 429（2026-11-18 一期审阅提出，用户定以后再做）

## 测试

- [x] 统一全量测试的入口，降低资源占用：包之间串行（`--workspace-concurrency=1`），Vitest 最多 2 个 worker（安静模式 1），最外层 `mise exec --` 固定 Node 24，几个 worktree 跑全量时共用一把锁排队——现在 `pnpm -r test` 同时跑 4 个包，Web 的 Vitest 不限 worker，一轮全量整机 load 到 10、CPU 86°C，另一个 checkout 同时跑全量时会互相拖出假超时（2026-11-06 herdr 一期验证时用户提出，记录在 `tmp/herdr/summaries/hd1-accept.md`「用户提出的资源占用问题」）
- [x] 简化 `pnpm test:hosted`（全部通过时约 9–10 分钟，e2e 步骤约 8 分钟）：每个用例都从零起中转、Server、构建一次托管 Web、两个静态站点和一个 Chromium，单次 4.7–6.4 秒，一轮约 80 次，占 e2e 时间约一半，CPU 也主要耗在这里。按性价比：① Chromium 每个文件只启动一次，每个用例开新的 context；② 托管 Web 每个文件只构建一次（端口写进了产物，要给每个文件固定一组端口；测版本的用例照旧单独构建），留意端口复用时上一个用例的连接串进来；③ 真实等待改成可注入的短时限（security 13 的 15 秒复查、登录过期用例 15 秒的有效期、B-O1 的验证窗口、写死的 sleep；已有 login-ttl-hook、verify-window-hook 这类注入点），pairing spec 4 几条 15–24 秒的还要查清在等什么；④ 对照 `hosted.test.ts`、`tunnel.test.ts` 与 Server 的隧道单元测试、中转慢测试有没有重复。每个用例各起一套 Server 和中转是隔离的代价，不共用。估计 ①–③ 做完 e2e 步骤到 5.5–6 分钟（未实测）。（2026-11-11 测试跟进任务 A 收尾时用户提出）

- [ ] 用 daybreak 扫码安全隐患 https://chatgpt.com/mcp-app/connector_openai_defense_factory/open_defense_factory

## Plan

- [ ] plan 上传优化：一版 plan 可以是整个 plan 目录（总 plan、各期 spec、设计稿），Web 上看得到文件结构、能打开每个文件，Agent 用命令行先看主文件和文件清单、再按需取文件，修订和执行都以整个目录为单位——现在只交得上一个文件，分期 plan 的 spec 进不了 Vibench，审阅和执行都看不到（2026-11-20 分析 桌面 App 项目 #4 时用户提出，[PRD 草稿](notes/2026-11-20-plan-directory-upload.md)）
