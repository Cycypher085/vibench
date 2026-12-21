---
created: 2026-12-20
tags:
  - coordinator
  - workers
  - design
  - web
  - server
---

# 统一 Coordinator 和 Worker 的标题下拉卡片

## PRD

[打开交互原型 A20-3](mockups/title-dropdowns.html) · #140 · T60、T61

Q80 已批准实施。A20-3 保留 A20-2 的布局，把 Worker 顶部的归档文字换成橙黄色归档盒。按此稿实施，无需再评审。

### 用户要解决的问题

从标题打开卡片时，用户想复制当前 Coordinator 的 ID，快速看出这条会话用了多少上下文、多久没有活动、下次还会不会接着用。两张卡片把这些信息放在同样的位置。配置提示只报改动数量和影响，想看改了哪里再展开对应项。

### 两张卡片共用的读法

顶部左边标明对象，右边放操作。下一行是「当前会话」、说明 ⓘ 和可用的会话操作。再往下从左到右读四列。

| 列 | 显示内容 |
| --- | --- |
| 模型 | Agent 标志、模型短名、推理强度图形和文字。Coordinator 优先显示实际强度，Worker 显示登记的强度，未指定时写「默认」。 |
| Context | 上下文占比和窗口容量，例如 `6% (1M)`。缺少容量只显示占比。 |
| Total | 从这条会话开始至今的时间，包含空闲时间。结束后停在结束时刻。 |
| Last | 距最近一次收发消息、开始或结束一轮的时间，精确到秒。没有活动时间或会话已结束时省略。 |

四列下方左侧写「上下文已用 57,895 token」和更新时间，右侧写「自动换会话 150K」等阈值。下面用一条进度条显示占比，短竖线标出阈值。点 ⓘ 看本条会话的计时方式、换会话条件和简报说明。

- Coordinator 窗口为 1M 时，150K 刻度在 15% 处。用量**超过** 150K 后，提示「空闲时收到下一批消息会自动换会话。」已要求换会话时优先显示请求状态。
- Worker 按各自的设定显示。400K 在 1M 窗口的 40% 处。阈值等于容量时刻度落在末端，超过容量时末端接虚线箭头，文字补「窗口外」。没有用量阈值就写「不按用量换会话」。
- 缺少容量时保留阈值文字，省去刻度和箭头。只有 token 数时显示已有数值，百分比留「—」。只有百分比时仍可画填充。完全没读数时写「暂时没有读数」。未知占比不画空条或 0%。
- 桌面并排四列，手机宽度排成两行两列，更窄时单列。长名称和路径可换行，超出可用高度时在卡内滚动。浅色和深色均可读。

### Coordinator

1. 在项目、设备、工作目录旁常显「复制 ID」。悬停或键盘聚焦显示完整 ID。点击复制全文，按钮短暂变成「已复制」，卡片保持打开。浏览器拒绝时就地显示可全选的 ID。End 后仍可复制。
2. 提示条按实际数量显示「中途改了 6 项，只对当前 coordinator 生效，重新读取会取消」。只计 Coordinator 中途改的项，开工选择和用户手动换的模型不计入。零项隐藏。早期配置将「重新读取」换成「改用配置文件」。每项的蓝色标记、Roles 展开详情和重新读取后的具体回执保留。
3. 保留在新窗口打开、工作报告、改名、End 和 Reopen。沿用换个模型、换一条会话的可用条件及成功、暂缓和失败提示。还没开过会话时保留原引导。结束后展示最后一条会话已有的读数，隐藏自动换会话提示与修改操作。

### Worker

- 从面包屑里的名字和固定状态行打开同一卡片。左上保留名字及字色、角色。右上从左到右为**橙黄色归档盒、调色盘、图钉**。归档入口只显示图标，不留底部文字按钮或分隔线。悬停、键盘聚焦和读屏均能识别「归档 Worker」。
- 点图标先进入原确认页，说明当前会话会停止、未送达的消息会取消、记录会保留，归档后会通知 Coordinator。取消或按 Esc 回到原按钮。只有点「确认归档」才执行。保留提交中防重、受阻时的任务提示和失败反馈。已归档或 Coordinator 已结束时隐藏归档入口。已归档仍可改色，图钉由「已归档」替代。
- 右上方的会话操作只为可切换的 Worker 提供「换一条会话」。成功后按钮置灰，下方显示浅色回执，重开仍可见，换好后消失。系统自动换会话的预告放在进度条下。保留派活或 @、直聊、缓存过期和原会话无法恢复的不同规则。已归档、连续失败或 Coordinator 已结束时收起换会话操作、刻度与预告。
- 下方依次是「查看会话」、Agent、目录。单条会话直接显示编号，多条可选并保留切换原因。选历史会话只改变阅读位置，面包屑标明所读会话。重开卡片时，用「当前会话 · 第 3 条」这样的标题标明读数和换会话操作的对象。归档仍针对整个 Worker。
- Agent 行保留完整模型 ID、Claude 运行方式和认证不符提醒。目录保留 worktree 标记。沿用置顶和改色行为。此次不增加 Worker 换模型入口，不改变会话调度和归档规则。

### 验收标准

1. 能复制打开的 Coordinator 的完整 ID。禁止剪贴板访问时仍能手动复制。六项改动的提示中没有逐项名称，重新读取后仍能查到取消了哪些项。
2. 两张卡片读数顺序一致。1M 窗口能同时分辨已用比例和 150K 或 400K 刻度。切换到小窗口、无读数、已过线时，能看出各自的状态。
3. Worker 正在输出时 Last 会刷新。阅读历史会话后，Total、Last、用量和换会话仍对应当前会话。已结束的时间不再增长。
4. 两个 Worker 入口、桌面和手机都能找到调色盘左侧的橙黄色图标。只点一次不会归档，取消后可继续操作。不能归档时看不到按钮。

## Tech Design

### 方案与接口

两张卡片共用会话读数和进度条。只共享展示逻辑，Coordinator 与 Worker 各自决定操作、提示和阈值。Coordinator 沿用现有的 150,000 token 阈值。Worker 用 `contextSwitch.tokens`，缓存条件独立说明。

两边按同一规则计算各自的 Last。给 `CoordinatorWorkerObservation` 增加必有字段 `lastActivityAt: string | null`，值为当前会话最近活动的 ISO 时间，无观测时为 `null`。随 `workerStates` 和 `archivedWorkerStates` 返回，同步提升 `API_VERSION`。复用已有会话观测，不加请求、轮询、存储或 Dispatcher 协议字段。

> 以上是用户确认过的决定，实现时要偏离先问用户。用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 服务端与数据流

- 在 `packages/http/src/coordinators.ts` 扩展观测类型。`apps/server/src/domain/coordinator-views.ts` 的 `workerObservation` 已按 `registration.currentSession?.id` 取得 `observed`。直接写入 `observed ? lastActivityAt(observed) : null`。与同文件的 Router 共用 `packages/coordinator/src/workers/stall.ts` 的算法，取 `lastOutputAt`、`busySince`、`turnStartedAt`、`turnEndedAt` 中最晚的一项。仅用回合结束时间会漏掉工作中的输出，用量更新时间也不能代替 Last。
- 检查详情、推送、归档拆分和初次加载。Web 的 `apps/web/src/lib/coordinator-view.ts` 缺省观测补 `null`。`apps/web/src/storybook/coordinator/project.ts` 在登记信息里剔除该字段，在观测映射里返回它。查找与 `lastTurnEndedAt` 同组的构造点，补齐故事和测试数据，保留原字段。
- 同步 `apps/server/src/http/api-contract.ts` 清单和 `packages/connection/src/version.ts`，以实施时最新 API 版本加一。在仓库根目录执行 `pnpm api:contract --record --base HEAD`，只向 `packages/connection/contracts/api-history.json` 追加指纹。按项目规则单独提交 `packages/http` 的改动并说明原因。

### Web 实现

以下路径相对 `apps/web/src/`。组件和样式位于 `features/coordinator/`。

| 位置 | 改动 |
| --- | --- |
| `TitleMenu.tsx` | 取已有的 `useParams().coordinatorId`，复制完整 `crd_` 标识。无路由的示例缺 ID 时不提供假值。复制成功用可读屏的行内状态提示约 1.8 秒，失败显示只读输入框并选中。切换对象时清掉旧状态。 |
| `PreferenceSection.tsx`、`lib/running-preference.ts` | 提示条仅取 `midwayChanges` 里 `by === 'session'` 的数量，按原话保留小写 coordinator。保留 `overrideMark`、`overrideNames` 和 `reloadedWords` 的详细回执。开工菜单不变。 |
| `TitleMenu.tsx`、`WorkerCard.tsx`、`Models.tsx` | 提取两边共用的四列布局和进度条，复用 `ModelFace` 的标志和强度。Coordinator 用 `observedEffort ?? choice.effort`，Worker 用登记的 `effort`。保留现有名称和认证提示。 |
| `lib/session-facts.ts` | 将 `sessionTimes` 入参收窄至需要的 `startedAt` 和 `lastActivityAt`。用 `currentSession.id` 在 Worker 的 `sessions` 里匹配起点，忽略历史阅读选择。缺当前会话时只用可确认的最后一条已结束记录。按会话或 Coordinator 结束时间固定 Total，缺起点不猜值。复用 `formatSpan`、`exactSpan` 和 `useNow`，秒级更新限于已展开的卡片。 |
| `lib/coordinator-work.ts` | 沿用 `workerContextCard`、`canSwitchWorker`、`workerSessionOption` 与 `nextInputSwitch`、`switchRequested` 的判断。保留 `workerInfoLine` 给固定状态行的紧凑读数。普通 Worker 不显示手动切换。 |
| `WorkersColumn.tsx`、`WorkerCard.tsx` | 两个入口沿用相同组件。由 `CoordinatorWorkPage.tsx` 经 `WorkersColumn` 传递结束状态和结束时间，沿用 `onArchive` 和 `onSwitch` 的权限判断。把现有归档按钮和焦点引用移到 `ColorPicker` 前，复用 `ThreadColumn.tsx` 在 Worker 归档记录里用的 `<Ic name="archive" />` 和 `coordinator.css` 的 `.ic-archive`。使用 `var(--amber)`，浅色 `#b97d06`，深色 `#e1a63a`。图标 16px，`aria-label="归档 Worker"`，用现有 `HoverTip` 提示同名文字。保留确认期间锁定和取消后的焦点恢复。 |
| `title-menu.css`、`coordinator.css`、`mobile.css` | 卡片宽度上限分别为 640px、416px，390px 手机分别留 12px、8px 页边距。按卡片内容宽度切换，367px 起四列，286–366px 两列，更窄单列。进度条高 6px。限制样式作用域，保留固定状态行和移动端面板行为。 |

填充取 `contextUsage.percent`，限制在 0–100%，不要从 token 数重算，部分 Agent 的百分比另有基准。刻度独立按阈值除以有效窗口容量定位。精确 token 数用千分位，更新时间取 `contextUsage.at`。Coordinator 按 `usedTokens > 150_000` 预告，与 `packages/coordinator/src/host.ts` 和 `packages/coordinator/src/control/delivery.ts` 一致。Worker 预告依服务端原因，进度条本身不触发操作。

把阈值作为进度条的输入。Coordinator 的文案、刻度和过线判断共用一个 150,000 的值。T66 单独规划拖拽调整，本次只显示刻度。Worker 继续读取自己的阈值。

### 实施步骤

- [ ] 先写 Worker 最近活动、时间计算、改动数量和刻度边界的行为用例，确认新用例在旧实现上失败。
- [ ] 增加观测字段，完成服务端映射、假 Server、API 版本与指纹更新，核对详情和推送。
- [ ] 完成共享读数与进度条，接入 Coordinator，调整复制 ID、配置提示和 ⓘ。
- [ ] 接入 Worker 两个入口，迁移归档图标和确认焦点，保留历史阅读、换会话、认证和显示设置。
- [ ] 同步相关故事、`kb/docs/server-api.md` 和 `kb/docs/coordinator/ui/` 下的 `02-work.md`、`03-workers.md`，按下表核对并提交。

### 测试与验证

| 对应标准 | 验证方法 |
| --- | --- |
| 1 | `apps/web/test/running-preference.test.ts` 覆盖混合来源、零项、六项、早期配置和回执。更新 `CoordinatorModels` 与 `CoordinatorPages` 里的旧文案，检查复制成功及受限时的手动路径。 |
| 2 | `apps/web/test/session-facts.test.ts` 和 `coordinator-work.test.ts` 覆盖 150K 等于和刚超过、400K、窗口外、未知值和百分比与 token 比值不同的场景。用固定种子的属性测试检查填充范围与刻度边界。 |
| 3 | `apps/server/test/coordinator-session-facts.test.ts`、`coordinator-clocks-api.test.ts` 覆盖活动更新、无观测、换会话和归档。`apps/web/test/coordinator-fake-contract.test.ts` 对照真实和假 Server 的字段归属。计时用注入时间或假时钟，验证结束冻结和缺失 Last。 |
| 4 | 更新 `CoordinatorPages`、`CoordinatorSessionPaging` 和 `CoordinatorMobileFlow` 里受影响的故事，覆盖两个入口、历史阅读、请求回执和归档确认。用桌面和手机宽度各看一张图，确认两套主题下的按钮顺序、可读性和换行。 |

按 `kb/docs/reliability-checklist.md` 复核假 Server 与辅助代码、新文件、计时、共享文案和重新挂载对阅读位置的影响。先在相应包内跑受影响的测试，收尾按项目要求依次运行 `pnpm test:remote unit --changed` 和 `pnpm test:remote stories`。此次仅涉及会话观测的读取与展示，调度和设备运行逻辑保持原样。
