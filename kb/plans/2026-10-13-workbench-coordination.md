---
created: 2026-10-13
tags:
  - workbench
  - coordination
---

# Workbench 执行协调记录

由 Codex coordinator 编写；主计划为 [Workbench](2026-10-13-workbench.md)。本会话只协调、审查证据和维护共享文档，不实现或运行应用。当前 checkout、当前分支串行执行，不建立 worktree，不发布 live。

## 决定

| 问题 | 决定 | 决策者 |
|---|---|---|
| 执行者 | 主要 Codex；所有 UI 代码由 Claude；UI 验收 Codex | 用户 |
| 未启动成功的 Issue 重新打开 | 无可恢复 ID 时回到 error，保留 reopened 关注并允许重试 | 用户于本轮确认 |
| 范围 | 按主计划完成第一期，再完成第二期；不包含部署 | coordinator 对用户执行整份计划的解释 |
| 调度 | 同一 checkout 串行写入，依赖审查通过后才派发 | coordinator，避免共享文件及测试碰撞 |
| Agent 参数 | 不指定 model/effort，使用各自默认配置 | 技能规则 |

## 所有执行者先读

根 AGENTS.md、本记录、主计划全文、自己模块 AGENTS.md。Server 任务读 dispatcher-protocol.md、server-api.md；Web 任务读 server-api.md、storybook.md，UI 还读 apps/web/DESIGN.md 并使用适用设计技能；验收读 acceptance.md、stack.md、apps/e2e/AGENTS.md、e2e-scenarios.md。

## 共享约束

- 只做分派的任务，不启动下一项、不修改本记录。后续任务要以审查过的实际接口为准。
- 不开 helper tab、不派子 agent；需要新的上下文由 coordinator 派发，避免失去追踪。
- 只 stage 自己修改的文件，不用 git add .；当前 checkout 可能有用户修改，不还原他人内容。
- 根 AGENTS.md、主计划勾选、known-issues.md、next-up.md、todo.md 归 coordinator；需要修改的内容写总结“交给 coordinator”。模块文档和任务指定 kb/docs 随代码提交。
- HTTP 契约及根配置按项目要求单独提交并解释原因。代码与对应文档一起提交，不把模块文档拆成孤立提交。
- 数据/逻辑先行为测试，bug 修复先复现；保留红绿证据。不要主动格式化或 lint。
- 不操作 live、不读取敏感文件、不启动 Docker；env 操作必须 envops。迁移严格走拷贝生成与演练流程，防止 dev 自动重启先执行坏迁移。
- UI 实现全部归 Claude，Codex 可以改数据层/纯逻辑/测试，但不能代修组件、样式、布局或 UI hook。验收发现 UI 问题回报 coordinator，交 Claude 修复。
- 真实验收前执行 agent-inspect-session.sh；超过 40% 时回报 coordinator，交新 Codex tab 验收。不要自行开 tab。
- 证据归 tmp/2026-10-13-workbench/<任务编号>/，截图也在其中。测试日志保留命令、退出码、通过/失败/跳过数量；不得把替身或未运行记成实机通过。
- 释放自己启动的 stack、浏览器及其他资源；既有用户 dev 不能停止。浏览器按项目规则 mac-dev-cleanup --only browser --min-age 2。
- 不扩展历史暂停的无关验收；本任务授权主计划要求的新 Workbench 隔离验收。

## 任务表

| 编号 | Agent 名称 / kind | 依赖 | 范围 | 验证 |
|---|---|---|---|---|
| A | workbench-foundation / codex | 无 | HTTP 契约、迁移（步骤 1–2） | 类型检查、迁移测试、dev 拷贝演练 |
| B | workbench-attention / codex | A | 关注与活动基础、会话接线（3–4） | attention 行为测试及 Server 回归 |
| C | workbench-server / codex | B | 生命周期、完整活动、查询及 API 文档（5–8） | lifecycle/activities/workbench 及 Server 回归 |
| D | workbench-data / codex | C | Web 数据层、假 Server（9–10） | 纯函数/sync/fake tests、typecheck |
| E | workbench-ui / claude | D | 第一期全部 UI（11–15） | Storybook 断言、旧故事回归、typecheck |
| F | workbench-acceptance / codex | E | 第一期独立 UI、e2e 场景、必要数据修复（16 前半） | 故事截图、交互、无真实 Agent 回归 |
| F2 | workbench-livecheck / codex | F | 第一期真实双 Agent 验收（16 后半） | 隔离 stack、双 Agent 原生证据、重启恢复 |
| G | workbench-timeline-data / codex | F2 | 第二期纯逻辑（17，20 的 newAttentions） | activities/newAttentions 行为测试 |
| H | workbench-timeline-ui / claude | G | 第二期 UI 与 hook（18–20） | Timeline、联动、通知故事断言 |
| I | workbench-final / codex | H | 第二期及最终独立验收（21） | 完整回归、UI 截图、通知验证及清理 |

## A：契约与迁移

范围：packages/http 全部新增契约，随后 Server schema、迁移、迁移测试；只做主计划步骤 1–2。先读 apps/server/AGENTS.md 的迁移说明。HTTP 可选字段保留旧实现兼容；新增 PushEvent 如造成现有消费者穷尽检查失败，报告具体位置，不偷偷扩展 UI 工作。

完成条件：契约独立提交；迁移对 dev 数据库副本演练成功，新列 null、新表为空、行数/外键不变；相关测试与 typecheck 有日志。schema 尚不添加业务行为，不回填历史关注。总结写清实际导出的名称与后续 B 使用的行类型。

## B：关注与活动基础

A 已完成于 5000ddb、640a861，先读 私有归档·2026-10-13-workbench-a.md 的实际接口。存储已有 issueActivities、IssueActivityRow、AttentionAction 等；HTTP 有 KnownIssueActivity/ActivityDataByKind。接线后恢复 views.ts 的 IssueView = Required<Issue>，移除 A 暂时加入的 WorkbenchIssueFields 例外。范围为 attention、activities 基础及 sessions/activity-events、ingest、service、launch、recovery 接线；先写 attention 行为测试，覆盖主计划表中成功/失败、优先级、quiet、兜底和三个 note。活动基础与关注共用事务，不切成相互依赖的半成品。生命周期 HTTP 路由和完整查询留 C。完成条件：关注行为可通过 harness 验证，Server 回归通过；已实施规则同步 server-api.md。

## C：Server 剩余业务

B 基础提交 5ee60ab，先读 私有归档·2026-10-13-workbench-b.md 的“交给 coordinator 与 C 的实际接口”；最终修订 hash 在状态表。复用 recordActivity、toActivityView、activityUpdated、clearAttentionAfterInput 和 ending Set，不重复实现或退回失败/迟到回执保护。步骤 5–8：结束/重开/搁置及并发保护，所有 Timeline 事件与读取/推送，workbench 查询，server-api.md。边界采用用户确认的 error fallback。完整主体变更推送（回答、版本、消息送达）、已结束命令及迟到事件保护要落实。活动的同毫秒排序沿用写入顺序；摘录按主计划 300 字符。完成条件：主计划 Server 测试表完整覆盖、已有回归通过、接口与契约一致；known-issues 改动建议交 coordinator。外部 kb/todo.md 修改不动。

## D：Web 数据与假 Server

C 已完成于 af6eaf0，先读 私有归档·2026-10-13-workbench-c.md 的实际接口及 kb/docs/server-api.md。步骤 9–10；可修改 app/queries.ts 的数据查询 hook、lib/*、storybook/fake-server/*、对应纯逻辑测试；不修改组件/样式/UI hook。补 availableActions ended 禁止恢复/输入，错误码包括 issue_lifecycle_busy。活动接口旧到新，同毫秒保持原序；subject 推送含完整对象，updatedAt 单调推进。Workbench projects 可含空项目，cards 无固定排序，历史 endedAt=null 不补造。完成条件：tab/排序/暂留、推送缓存同步、假 Server 生命周期与活动规则测试通过，给 Claude 提供函数签名与用法；假 Server 文档同提交。使用适用的 react-spa-data 技能；外部 kb/todo.md 不动。

## E：第一期 UI

由 Claude 独占 UI 写入。D 已实现于 4d3d3a6，先读 私有归档·2026-10-13-workbench-d.md 的“交给 E / Claude 的实际接口”。步骤 11–15：路由、布局、卡片、Issue 栏、Session 栏、嵌入 plan 审阅及全部指定故事。useWorkbench/useActivities 已合并推送，写入后 sync.storeIssue(result)；lingering 只给标记文字，UI 必须保存原项目/索引，不重复算 Tab 数量。无 ID 的 reopened/error 要提供重试；ended 禁输入恢复。复用现有行为，不改变手机页面；可新增布局依赖，pnpm add，根 lockfile 按仓库要求另提交。按主计划用 context7 核对 react-resizable-panels 当前 API，shadcn 能力不可用时记录后按官方方式获得组件。使用 impeccable 与适用 React 技能，但已有 PRD/设计决策不重新征询。更新 apps/web/AGENTS.md、DESIGN.md 和 storybook.md。完成条件：全部 UI 状态有故事和交互断言；容器批注先测试；旧故事不降低断言并通过；UI 独立验收留 F。不要因篇幅将规定功能静默推迟；若上下文不足，提交完整交接供 coordinator 续派。外部 kb/todo.md 不动。

## F：第一期独立 UI 验收与 e2e 场景

E 已交付 18e7b92、e163e5c（文案收尾提交见状态表），读 私有归档·2026-10-13-workbench-e.md。71 个新故事，957 Web 测试通过，旧断言未改；其自检图不替代本次 Codex 独立验收。为保持验收上下文，原 F 拆为 F/F2，顺序不变，这是 coordinator 的执行安排。

先处理 E 发现的假 Server 偏差：busy && !waitingForUser 会将等待提问误算不忙，真实 Server 按 turnActive/backgroundTasks 计算。先红测再修，相关故事回归；只改数据/纯逻辑/测试，UI 组件/样式/hook 返给 Claude。再独立核对 71 故事覆盖，启动自有 Storybook，截图实际查看四档视口、浅深色、七原因、Plan 容器批注与主要交互；不要只看自动断言。补指针拖栏、刷新存储、等待时间 30 秒刷新（E 未测）、手机入口与旧手机页面回归。按计划风险复现双 useTimeline 中一个卸载导致缓存范围外推送丢失；若能复现可在纯数据层先测试再修，证据写清。

补 e2e“Workbench 关注”场景及 e2e-scenarios.md，按默认模式确认注册/跳过，真实执行交 F2。基于实际改动跑必要默认回归和 typecheck，不重复已有效验证的无关测试。不能修 UI，失败带证据及准确故事/步骤返回 coordinator，保持验收状态为失败/待复验。完成条件：UI 标准逐项矩阵、截图及交互证据、代码提交、固定 f 总结与清理；不启动真实 Agent，避免上下文耗尽后占着资源。

### F 返工：连续拖栏

F 在 d962fb2 完成数据修复、e2e 注册及独立验收交付，但 UI 验收失败。Claude workbench-ui 先读 F 总结的“必须交 Claude 的拖栏缺陷”，复用 f/pointer-continuous.mjs 和原始事件证据定位，不假定根因。只修此 UI 缺陷，先补多次 pointermove 保持按下的失败回归，再修复；两条分隔线、折叠/刷新不能退化。运行定向故事及类型检查即可，不重复整套。更新 E 总结返工节，证据归 e/resize-fix/，代码和文档同提交。外部 todo 不动；完成后交原 F Codex 独立复验，Claude 的自检不替代独立验收。

## F2：第一期真实双 Agent 验收

实际基线：F 数据/e2e 提交 d962fb2，Claude 拖栏修复 68d494b，独立拖栏复验提交见状态表。新 Codex 上下文读 acceptance/stack/e2e 文档、E/F 总结，尤其 F 的 21 项矩阵；执行 agent-inspect-session.sh，遵循用户 40% 阈值（文档旧 30% 不覆盖用户指令）。无需重复 F 已通过的界面和默认回归。

先最小真实回合检查两种 Agent 额度，再隔离 stack 从 Workbench 页面走规划提问/回答、plan V1/批注/V2/执行、结束、重开/续消息；核对两种 Agent 关注规则、原生会话 ID 和完整原文。覆盖打断、搁置、忙碌结束确认、处理后卡片暂留，验证两次 Dispatcher 重启和手动恢复；补 F 矩阵的真实后台、推送排序、历史不回填等缺口，写明每项由哪个层次的证据证明，不能将静态故事计作真实动态证据。按 e2e-scenarios 运行新增 S17 与修改后的 S5，其他真实回归仅按 acceptance 的受影响范围选择，不重跑历史暂停项目。

UI、Server 数据、原生记录三层留证，保留失败轮，不能直接 API 写入或 SQLite 造状态替代页面操作。只用本轮独立 stack，不碰 dev/live；归档后释放全部自有资源。UI 缺陷交 coordinator 转 Claude，不能自己修；纯数据/验收脚本错误先复现再修，可修改所属模块及总结，根共享文档留 coordinator。若范围超过上下文承载，及时写已完成矩阵、准确剩余步骤和资源归属，交 coordinator 新 Codex 续接，不能静默省略。

固定总结 私有归档·2026-10-13-workbench-f2.md、证据 tmp/2026-10-13-workbench/f2/。完成条件：真实验收矩阵、原生记录、截图和资源清理齐全；额度阻塞保留原文，不循环重跑，继续独立检查后报告 coordinator。外部 kb/todo.md 不动。

## G：第二期纯逻辑

F2 已完成 1916c9a，先读其总结的实际结果和边界；不重复真实走查。步骤 17 及 newAttentions 测试/实现。只写 lib/activities.ts、lib/attention.ts 等纯逻辑、对应测试和交接文档，不写组件/样式/UI hook。先行为测试，再实现完整 PRD Timeline 显示映射：所有已知 kind、未知 kind 兼容，edited 短值旧→新/长字段展开数据，问题与回答、plan 版本结果、配置快照、origin、三种关注标记、稳定新的在上、历史提示判定。不要把 UI JSX 或 DOM 行为塞进数据函数。链接/定位输出沿用实际 sessionId/itemId，plan 审阅路径可提供结构化参数；先查 HTTP 契约和现有 subject，不能猜字段或复制一套类型。

newAttentions(previous, cards, openedAt) 明确首次快照、页面打开之前、重复推送、断线读回旧关注、清除后同 since、真正更新 since 的行为；以 since 作身份，通知去重的必要状态契约交给 H，避免清除关注后把已通知的旧值忘掉。覆盖乱序或时间边界，函数无浏览器 API。完成条件：红绿与定向数据回归/typecheck通过，固定 g 总结写清导出签名、每个渲染字段来源、H 的调用例子、决定与未验证项；证据归 g/，代码和文档同提交。外部 todo 不动，共享文档留 coordinator。

## H：第二期 UI

新 Claude 会话执行步骤18–20，先读 G 总结 私有归档·2026-10-13-workbench-g.md 的签名与调用规则（8f609bb），E/F 的实际组件/拖栏修复交接。使用适用 impeccable/React 技能。写 IssueTimeline、事件定位加载/高亮、标题数量、Notification hook；UI全部由你实现，勿扩 Server/HTTP。

复用 activityTimeline 的15种已知kind与未知兼容、真实subject/快照、三种关注标记及历史提示；长回复通过 api.getItem 取真实全文，显示 loading/失败/重试，不把300字摘录冒充全文。创建/编辑长字段、问题选项/答案/整体意见、Plan结果/版本审阅、origin附注按PRD完整呈现；activityTarget 的数值条目ID与plan字符串itemId不能混用。新的在上，等数据加载后再判断历史提示。

扩展 Workbench context 与 SessionPane：点击事件打开必要折叠/抽屉，切正确会话，按hasOlder有限推进到目标条目后定位并高亮1.5秒；缺失条目、失败、快速切Issue/会话和组件卸载不得死循环或滚错会话。支持重复点同一事件。定位与自动跟随协调；不破坏68d494b连续拖栏修复或手机旧行为。

页面级提醒生命周期跨Issue/Tab/plan保持openedAt和seen，始终消费newAttentions返回的seen（即使前台/权限拒绝），离开Workbench才丢弃。标题计数随缓存变化、离开还原；首次pointerdown用户手势请求权限，无API/拒绝静默。后台或失焦才通知，tag=Issue+since，项目/标题与原因准确，点击focus并跳attention；卸载时清监听/定时器/通知句柄。通知创建失败在顶层effect/事件处理边界处理，不增加重复提醒。

故事覆盖每kind、三关注标记、历史/加载/错误、全文展开、Plan链接、跨会话分页定位与真实滚动/高亮断言、窄屏抽屉、通知授权/去重/点击/标题还原。逻辑bug先复现再修；UI故事测试按仓库规范。必要全Web故事/旧回归和typecheck通过，更新apps/web/AGENTS.md、DESIGN.md、storybook.md，代码与文档同提交。固定h总结，证据h/。独立截图与真实系统通知交I，不将模拟Notification故事当作实机成功。外部todo不动；不另开agent，若context不足写交接给coordinator续派。

## I：最终验收

H 已在2fd72a1交付，先读h总结和G数据契约；33新故事、全Web1069、全仓typecheck已通过，不重复已验证且无新改动的全量回归。使用新Codex上下文，实机前查40%阈值。任务为步骤21及最终独立签收，不做新功能。

先独立检查33故事覆盖15kind、未知事件、三关注标记、长字段/真实全文加载失败与重试、历史提示；截图浅深色、桌面/窄容器和抽屉并实际看图。用真实指针/滚动核对旧会话分页定位、重复定位、用户滚动停止自动保持、1.5秒高亮、快速切Issue/会话竞态、退出/再进入；H故事断言不能替代本次独立交互。通知替身故事验证去重、标题、权限、路由生命周期可沿用，但需实际浏览器后台触发Notification、点击后focus/目标Issue、标题数量与离开还原的独立证据。不能用new Notification替身、手动调用onclick或构造DOM通知卡片冒充系统通知；若浏览器/OS限制，保留具体失败和能验证的层次，不静默降标准，不更改全局系统通知设置或安装环境来绕过。

第二期6项标准逐条给矩阵。至少在自己的隔离真实环境从页面编辑草稿标题/Agent、完成真实提问/回答与一轮Agent回复，核对活动显示、处理后等待时长及会话定位。无需重跑F2全部两Agent流程；选一种Agent足以覆盖未改变的Server契约。第一期以来历史事件可复用F2归档真实数据进行独立副本只读展示/审计，必须写清方法，不能把新创建样本冒充升级前历史，也不能恢复旧Agent或碰dev/live。新活动推送到Timeline无需刷新，全文与原始消息一致；保留先前已通过的F/F2结论和KI-83边界。

UI发现先以故事/脚本复现、截图、具体步骤交coordinator转Claude，不代修组件/样式/UIhook；纯数据/验收错误可按TDD修。结束前归档、清理全部自有浏览器/stack/进程，固定i总结、证据i/、代码文档提交。写清实际命令/计数、各标准通过/失败/阻塞，不将浏览器替身当真实通知。若context不足及时落盘资源归属/剩余矩阵交coordinator续派。外部todo不动，根共享文档及勾选归coordinator。

## 每项交付

### H 最后收尾：逐 kind 独立故事

I 已在 b4f3399 完成六项独立验收、真实系统通知和清理，无产品缺陷。coordinator 对照步骤18发现，H 的 EveryKind 综合故事覆盖全部kind，但尚未满足“每种kind一个故事”的独立入口要求。原Claude只在IssueTimeline故事/场景数据中补15种已知kind的独立故事，每个断言该kind主要内容；未知kind可另保留/补独立入口，综合故事及旧断言不删。不要改产品组件/逻辑或重跑真实环境。只跑新增/受影响Timeline故事和Web typecheck，更新h总结/故事文档并同提交，证据h/kind-stories/。既有I逐kind视觉与真实证据继续有效，不重复全量验收。外部todo不动。

- 总结固定路径：私有归档·2026-10-13-workbench-<编号小写>.md，包含实际提交、实现范围、自己的决定与理由、命令/测试计数/证据路径、未验证部分、交给 coordinator、资源清理。
- 证据固定路径：tmp/2026-10-13-workbench/<编号小写>/。
- tab 最后一条消息写提交 hashes、总结路径和是否完成；不能只说 done。

## 状态（仅 coordinator 编辑）

最新审查基线：13b34a5。两期21步全部完成并签收，见总总结（私有归档 2026-10-13-workbench.md）。H 全Web1069项及全仓typecheck通过，I独立六项验收、真实Chrome/macOS通知显示/OS点击/目标路由/标题还原通过。H最后只补独立故事，27个Timeline故事、新16个分别隔离运行及Web类型检查通过，未改产品逻辑，I证据继续有效。全部自有应用验收资源已清理，执行tab保留供用户回看；未部署live。

F2 双 Agent 21 项矩阵、S5/S17 真实通过、73 项原生核对、78 截图与清理已审查签收。Codex V2 首次交 Claude 转入规划而未实现，批准 V3 后完成；原文与关联正确，不改写用户 plan。普通 Codex 打断后 shell 继续至自然结束，登记 KI-83，保留边界而不宣称立即停止。第一期验收标准结合 F/F2 证据勾选，不代表物理手机、历史 Agent 重启或所有 Agent 专有分支都已实测。

F 数据修复 d962fb2 已审查：961 Web 回归、追加定向 82 数据与 1 故事、全仓 typecheck；e2e 默认 79通过/35跳过。F 原连续拖栏失败由 Claude 68d494b 修复，Codex ab60bb6 独立 53 个阶段全部通过，12 张复验截图、4 项 CDP 回归和资源清理齐全。E 原始结果为 71 个新增故事、957 Web 测试与全仓类型检查通过。

审查基线：4d3d3a6。A 的 SQL、类型、总结、回归日志及副本 JSON 已审查：13 张旧表数据不变，7 列全 null，活动表空，外键/完整性通过；HTTP 22、迁移 30、Server 753 测试与全仓 typecheck 通过。B 已恢复 IssueView 必填检查，关注 57、Server 810 与全仓类型检查通过；审查发现摘录 200 而计划为 300，返工增加 2 项红绿测试后通过，Server typecheck 通过。C 生命周期、Workbench 查询与总结已审查，Server 851、全仓 typecheck 通过；真实 Agent/UI 留 F。D 数据层/纯函数/假 Server 及交接已审查，Web 867（含旧故事）、全仓 typecheck 通过，清理日志无残留。外部 kb/todo.md 新增 worktrunk 想法不动、不提交；无并行执行任务。跨日后沿用本轮固定交付路径。

| 任务 | 状态 | Agent / tab | 结果提交 | watcher handle |
|---|---|---|---|---|
| A | accepted | workbench-foundation / w1B:t4Q (w1B:p63) | 5000ddb、640a861 | 12514 已结束，settled: done |
| B | accepted | workbench-attention / w1B:t4R (w1B:p64) | 5ee60ab、de4c1d6 | 2817 已结束，settled: done |
| C | accepted | workbench-server / w1B:t4T (w1B:p66) | af6eaf0 | 2797 已结束，settled: done |
| D | accepted | workbench-data / w1B:t4V (w1B:p67) | 4d3d3a6 | 86556 已结束，settled: done |
| E | accepted | workbench-ui / claude / w1B:t4W (w1B:p68) | 18e7b92、e163e5c、a1e0169、68d494b | 24137 settled: done；拖栏红4→绿4，14故事及typecheck通过 |
| F | accepted | workbench-acceptance / codex / w1B:t4X (w1B:p69) | d962fb2、ab60bb6 | 82051 settled: done；独立复验通过 |
| F2 | accepted | workbench-livecheck / codex / w1B:t4Y (w1B:p6A) | 1916c9a | 70416 settled: done；资源已核清 |
| G | accepted | workbench-timeline-data / codex / w1B:t4Z (w1B:p6B) | 8f609bb | 59553 settled: done；69新增/218回归及typecheck通过 |
| H | accepted | workbench-timeline-ui / claude / w1B:t40 (w1B:p6C) | 2fd72a1、13b34a5 | 44279 settled: done；逐kind故事已审查通过 |
| I | accepted | workbench-final / codex / w1B:t51 (w1B:p6D) | b4f3399 | 80686 settled: done；六项通过/资源已清理 |
