---
created: 2026-12-12
tags:
  - coordinator
  - mobile
  - web
---

# Coordinator 手机版 · 逐件处理，保留现场

## PRD

### 目标与依据

用户离开一小时，拿起手机就能找到需要自己做的决定。答完问题能看到 Router 怎么接手，也能跨 Coordinator 处理下一件。离开时分得清哪些已经解决、哪些还在等。

以 #123 已确认的 [D Alt 1，15 个画面](mockups/d-alt1.html) 为准，保留 [Coordinator PRD](../../docs/coordinator/prd.md) 的业务行为。设计稿里的横向画廊、章节按钮、模拟取消、模拟跳过和示例键盘仅供评审。实际产品一次显示一个工作屏，内容随真实进展变化。

### 使用过程与验收标准

以下各项都要通过。括号为设计稿画面编号。

**A · 首页和入口（01、15）**

从手机导航进独立的 Coordinator 首页。上方把各个 Coordinator 的待办平铺，写明归属、原因、等待时间和总数。下方保留全部 Coordinator、新建、已结束和重开入口。同名时显示项目以便区分。点事项落在对应位置，点名称先看进展。「从第一件开始」与点首项一致。没有待办时仍能打开工作页，没有项目时说明如何开始。加载、重试、离线和确实为空要能区分。

**B · 工作屏（02、09、14）**

顶部显示下一步，通常两行能读完，超长可展开。优先露出出错、停滞、等用户的 Worker 及阻塞原因，放不下时按实际宽度显示「另有 N 个」，可查看全部和已归档的 Worker。点 Flag 定位原因，点 Worker 看现场。阅读长 Thread 时进展区可收成一行，回顶或点开恢复。点标题旁的全局按钮或从顶部下拉看 Status、Flags、Tasks、Decisions、Artifacts。关闭后回到之前的消息和位置。

输入框上方留一个主要操作，先展示需要用户介入的 Router，再展示 Question，最后是本轮下一件。其他待办仍有数量和入口。两组问题与 Router 故障并存时，能选组、看材料、存草稿，恢复后再交。没有事项时收起操作区。

**C · 回答（03–06）**

点问题直达对应组和题。托盘升起后收起进展区，Thread 仍能滚动。选项只选中并前进，点题号可回改。每题可写原话、保留选项并补充、跳过。随时核对，核对页可给整组补一句。键盘弹起时题干、材料入口和核对动作仍可触达。全屏看完材料返回原题。收起、换组或刷新后找回未提交的回答。

提交前写清未答数量、Router 会看到「没回答」、这些题将离开等待。允许全部跳过。取消的题写明原因，退出计数；整组取消时关闭托盘并解释。每组只提交一次，只唤醒 Router 一次。失败保留草稿，成功后先看自己的回答和随后到来的回复，再手动继续。没有批量按建议，也不自动换组。

**D · 连续处理（06–09、12、13、15）**

> 2026-12-17 用户改了两条（T93）：去掉「本轮先略过」，本页的事全部处理完才出现下一件；答完一组后，剩下的问题直接显示在输入框上方，点了才打开。下表「本轮略过」「本轮可先去下一件」和验收顺序以此为准，现状见 `kb/docs/web/data.md`。

| 事项 | 完成条件 | 仍未完成时 |
|---|---|---|
| 一组 Question | 提交成功或开放题全部取消 | 收起只存草稿。跳过题目与本轮略过整件事分开 |
| Router 需要人 | 恢复处理并确认原故障已解除 | 正在尝试时不重复发起。失败显示原因，可重试或本轮略过 |
| blocking Flag | 已关闭或不再阻塞 | 查看、发话、交回都保留它。本轮可先去下一件 |
| Router 在事情停下来时给出的回复 | 目标回复实际出现在前台可读区域 | 列表预览、页面预加载和面板遮挡都不算读过 |

本轮从所点事项开始，显示下一件的归属和原因。新到事项不抢焦点，已在别处处理的自动跳过。没有下一件就显示「回待办」，点后回到首页，仍未解除的事继续列出。验收用设计稿示例的顺序从四件开始，交两题，恢复另一个 Coordinator 的 Router，跟进 F2，读完最后一条回复，回首页只剩 F2。

**E · Worker 现场（10–12）**

半屏显示最近会话、工作多久、多久没有输出、正在做的事，可展开全屏。发送恒在输入框右侧，回车换行，支持附件。打断在状态行，仅可打断时出现，等系统时隐藏。直接谈之前和期间都说明 Router 看不到这段对话。交回后依次显示正在写总结和实际送达情况。不得把原对话发给 Router。旧会话只读，归档后发话沿用重新启用确认。Router 输入框里的 @ 直通保持原行为。

**F · 返回和兼容**

系统返回优先关查看器和顶层面板，再回工作屏、首页。刷新或从外部链接进入能找到原目标。目标已失效时解释原因，保留回到当前进展的入口。横竖屏切换、断线再连、快速切换两个 Coordinator 后，草稿、附件、选中对象和滚动位置各归其主。桌面三栏、首页分组及原链接照旧可用。已结束页面只读，可重开。

### 范围

交付一版可完整使用的手机版。沿用现有的新建、模型、Provider、Router 模式、提醒、文件查看和生命周期能力。无需重新设计桌面、合并 App 首页「轮到你」、改变 Agent 调度或实现系统通知投递。为通知保留直达目标，站内待办不依赖用户订阅通知。

## Tech Design

### 方案与依赖

按一次整体验收安排，下面的步骤可分别验证。复用现有路由、命令、同步和草稿，宽度小于 768px 时切到手机布局。列表和工作屏都从同一份数据派生。以 [现有 HTTP 与推送计划](../coordinator/http-and-push.md) 的已读位置和 D245 判定为基础，先补站内需要的部分。与 [Coordinator 总计划](../coordinator/index.md) 的待定项核对，避免两次实现已读和回复判定。

### 数据与接口

以下为落实已确认交互的拟议实现。已有行为以 [Server API](../../docs/server-api.md) 为准。

1. **已读**。沿用原计划的 `crd_read_marks`，按用户和 Coordinator 唯一，记录最大已读 `seq`。旧数据无行，详情 `readSeq: number | null`。新增 `PUT /api/coordinators/:id/read`，请求 `{ seq: number }`，返回 `{ readSeq: number }`。校验整数且在 1 到当前末条之间，越界 400，不存在 404。单条原子更新取大，允许 ended，不唤醒 Router、不改业务版本、不产生 Thread 或推送。
2. **回复待办**。在可信 Router 回合结束的事务里，按 PRD §5.8 与 `packages/coordinator/src/clocks/quiet.ts` 的 `ballSomewhere` 检查是否刚进入停下来的状态，还要排除未完成 Task。记录该次有效非空回复的 seq、时间和短预览，按 Coordinator 取最近一次。重复空闲整理、失败、迟到且未采信的回合不覆盖。即使同一条同时属于回答用户，也只产生一个候选。旧历史不凭当前空闲状态回推。候选随 Coordinator 保留，独立于通知投递和清理。
3. **列表**。给 `CoordinatorSummary` 增加 `settledReply: { seq: number, at: string, preview: string } | null` 和 `readSeq: number | null`，详情沿用相同读值。仅手机把 open 且候选未读的行派生成回复待办。原 `attention` 和 `attentionCount` 含义不变。已读成功合并到列表和详情，同一主机、账号、Coordinator 取大，其他浏览器回前台补读。禁止按首页行数逐条加载 Thread。
4. **整组补充**。现有提交只支持逐题文字。扩展 `POST /api/coordinators/:id/question-groups/:group/answer` 的正文和分组 `user.answer` 内容，新增可选 `note?: string`。复用同一条 entry、一次提交和一次唤醒。全空白省略，其余原样保留。兼容旧单题、分组无 note 的历史，更新草稿、核对页、桌面和手机回显及 Router 收到的文字。
5. **定位**。保留 `?focus=router`、`?question=`、`?flag=`、`?task=`、`?worker=`，增加 `?reply=<seq>`，由 `paths.coordinator` 构造。定位复用 `sync.coordinators.loadAt`，无需增加分页协议。本轮略过只存在本次导航中，不写 Server。

### 风险

- 已读位置是一条递增游标。直接跳到较新消息不能替用户读掉被跳过的待办。若未读候选尚未可见，把上报值限制在它之前。收到新候选时用实际可见的 seq 确认，旧回执不能抹掉新条目。
- 「已交回」「Router 已收到总结」「Router 已处理」对应不同事实。只有请求回执时只显示已发起。缺少送达证据时展示当前能确认的最近状态。
- 实施前核对原计划是否已有新实现。已有读标记、回复投影和组备注优先复用。改表按 Server 迁移规则，确认历史库升级和备份恢复路径。

> 以上交互由用户确认，数据和接口为配套技术方案，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状与改动位置

- `apps/web/src/components/app-header.tsx` 的 Coordinator 链接只在 lg 以上显示。给窄屏导航补入口，检查折叠菜单、图标名称和面包屑空间。`pages/CoordinatorsPage.tsx` 和 `pages/CoordinatorPage.tsx` 都经过 `features/coordinator/DesktopOnly.tsx`。把断点选择移到共同数据容器内部，保留连接提示、顶栏占高和懒加载占位。所有以下 Web 路径相对 `apps/web/src/`。
- `lib/coordinator-home.ts` 的 `inboxGroups` 供桌面继续使用。手机抽取同一套文案和目标，按件打平。需要操作的事项先从每个 Coordinator 各取一件，余项按相同方式逐轮补入。每轮按等待时间从长到短。操作类事项全部列出后再排未读回复。同一 Coordinator 内沿用 Router、问题、Flag、回复的优先顺序。同时间按稳定键排并去重。每项带 Coordinator ID，Question 以 `askedEntry` 标识组，题号只负责定位。Flag 用编号，故障用发生时间区分各次，回复用 seq。保留原始组标识，不能只用首题编号，首题可能取消。
- `features/coordinator/CoordinatorWorkPage.tsx`、`ThreadColumn.tsx`、`AnswerPanel.tsx`、`WorkersColumn.tsx`、`WorkerComposer.tsx` 复用内容和命令，手机单独组织布局。把滚动锚点、正在输入的内容和在途请求放在布局切换之外。用同一个面板栈处理标题、Worker、答题、附件和返回。拖动手势都有按钮替代，内层滚动到边缘才允许收起，键盘出现时用可视高度和安全区更新布局。
- `lib/coordinator-sync.ts` 和 `app/coordinator-queries.ts` 继续负责正在看的 Coordinator、列表更新和补读。先应用显式目标，其次用打开时的 readSeq 放置分界，最后回到最新页。只在目标消息已渲染、页面前台、可读且未被面板遮住时记已读。限频合并，失败留待补读核对。切换主机、退出登录和连接换代时丢弃过期响应。
- `apps/server/src/domain/coordinator-views.ts` 当前给出固定空的 readSeq，attention 最多 20 项。扩展汇总与详情，列表批量取读标记及回复候选。路由在 `apps/server/src/http/app.ts`，契约在 `packages/http/src/coordinators.ts`。回复候选从 Coordinator 包提供的读口取，不能把业务判断搬到 Dispatcher。
- 组备注依次检查 `packages/coordinator/src/commands.ts`、`src/composer/batch.ts`、`packages/prompts/src/coordinator/` 的 `questionAnswersText` 和 [Agent 消息规则](../../docs/agent-messages.md)。Web 扩展 `lib/coordinator-answer-draft.ts`、`lib/coordinator-answers.ts`，旧草稿缺字段按空处理。失败、取消、刷新和迟到回执复用原有保护。

### 实施步骤

> 2026-12-12 全部交付（API 104）：`81142c87`、`0ffe87c5`、`35e5500f`（数据与接口），`28542b68`（首页与工作屏），`0b713a28`、`098c84f2`（答题与 Worker 现场），`61403034`（联调修复）。联调在隔离 stack 的真实 Claude（Sonnet）、390×844 触控模拟里做的；iPhone 真机见 `kb/next-up.md`，其余小项见 KI-165。交回总结里 Worker 可能引用私聊原句（含你的决定），用户 2026-12-12 定为有意的取舍：交回的是总结，由 Worker 写，不限制引用，不改交回提示。

- [x] **1 · 锁定行为。** 读涉及模块的 AGENTS 和 [Web 数据规则](../../docs/web/data.md)。先为已读、回复候选、整组备注、队列和可见性写失败用例。以设计稿三个 Coordinator 建 FakeServer 场景，包含重复题号、取消、断线、延迟返回。确认现有桌面入口和操作清单。
- [x] **2 · 补数据。** 实现迁移、事务记录、批量投影、已读写入和组备注。同步 `storybook/coordinator/project.ts`、`storybook/fake-server/coordinators.ts` 和 `apps/web/test/coordinator-fake-contract.test.ts`。更新 API_VERSION、`apps/server/src/http/api-contract.ts`，运行 `pnpm api:contract --record --base HEAD`。按仓库规则单独提交 HTTP 契约并说明原因。用旧库样本、空库和并发写验证。
- [x] **3 · 接通首页和工作屏。** 接入小屏入口、列表、详情、Thread 分页、全局面板和目标定位。验证从首页、直接 URL、刷新、返回分别进入，桌面三栏不变。在各屏上检查新建与已结束两种极端状态。
- [x] **4 · 跑通本轮待办。** 从所点项建立本轮稳定键序列，保存当前项和已略过项。每次继续前和最新清单求交，保留当前回执，不因推送重排抢焦点。新事项在首页可见。超过 20 条时保留准确总数和展开入口，按需用对应详情补齐开放组和阻塞 Flag，未补齐不宣称全部处理完。跨 Coordinator 只换目标，不叠加一串返回历史。落点已关闭、权限消失、离线时给出可恢复路径。
- [x] **5 · 答题与恢复。** 复用题组状态和草稿。收起再打开定位到当前题，提交前对照最新开放题，409 时重读。整组备注和题目一同提交。答题成功展示回执，等实际 Router 回复。最终停止用 `switchRouter`，需要手动处理的额度等待沿用 `retry`，自动重试和等待设备不冒充最终停止。请求在途禁止重复操作，`switched` 只表示切换请求的处理方式；用原 batch 的成功结果确认恢复，失败留在原处。
- [x] **6 · Worker 与返回。** 接入 Worker 选择、直接谈、交回、打断、附件、查看器。复用 `send` 的 `via: 'session'`、`handBack`、`interruptWorker` 和现有错误文案。观察后续事件更新状态。快速切 Worker 后旧结果不能落入新面板。完成 01 到 15 的连续旅程。
- [x] **7 · 收尾。** 对照下表验收，更新 server-api、Web 数据和 Storybook 文档、Agent 消息样例及原 Coordinator 计划的对应进度。只勾实际交付的已读和手机能力，保留通知投递待办。

### 测试与验证

| 对应验收 | 检查方法与通过条件 |
|---|---|
| A、D | 固定种子生成跨项目同号、取消首题、同时结束和新增、超过 20 条的队列。每轮不重不漏、总数正确、略过不写业务状态。FakeServer 与真实投影做差分测试 |
| B、F | 页面故事覆盖 320、375、430px，跨 767 → 768 → 767px，先变大再变小。测长中英文、深浅色、空数据、旧消息分页、重连、两个不同 Worker 的同序号回复。锚点稳定，布局不横溢，订阅不重复 |
| C | 1–4 题，选项加文字、纯文字、全跳过、取消一题或全组、整组备注、两个页面抢答和提交中切换。断言一次 user.answer、原文含首尾空白、只有一次唤醒，旧历史仍可读。跑消息快照 |
| D | Server 测 readSeq 非法值、并发大小写入、跨登录、ended、无额外事件。用假时钟控制回执，覆盖空闲重复、尚有 Task、提醒和迟到结果。浏览器测遮挡、后台、跳读和读旧回复时新回复到达。重试 200 后再失败仍可处理 |
| E | 直接谈与 @ 路径对照。交回写总结、送达、失败分别核对。打断在途、等待系统、历史会话、附件未送达和重新启用观察正确按钮与提示 |
| A–F | 在 `pages/Coordinator*.stories.tsx` 补手机路由故事，按 01 → 03–08 → 09–13 → 15 连走，另从 02 打开 14 返回。桌面原故事继续通过。实际手机检查软键盘、中文输入法候选、底部安全区、浏览器返回、手势和全屏材料 |

按 [测试说明](../../docs/testing.md) 只跑相关用例，新逻辑先见失败。联调按 [验证步骤](../../docs/verification-steps.md) 在 `pnpm stack` 用真实 Claude 走 C0、Y2–Y4，涉及附件加 Y6。补走一次手机提交整组备注、同一用户第二个浏览器复查已读。故障注入放在隔离环境，不能动 dev 或 live。记录模拟与真机各自证据，未验 Safari 的部分单列。

开发收尾在根目录顺序运行 `pnpm test --changed`、`pnpm typecheck`、`pnpm test:stories` 各一次。按 [核对清单](../../docs/reliability-checklist.md) 检查 R1 契约对照、R2 新文件、R3 时间、R4–R5 在途和送达、R6–R7 多入口和文案、R9–R10 挂载与视口；如触及进程或会话存储再查 R12–R14。按实际命中记录验证、核对、没验证。
