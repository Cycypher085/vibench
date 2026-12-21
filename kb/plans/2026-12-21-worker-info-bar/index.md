---
created: 2026-12-21
tags:
  - coordinator
  - workers
  - design
  - web
  - server
---

# Worker 显示实际 Effort，信息栏与中栏提醒等高

## PRD

[打开新旧对照原型 A70-3](mockups/worker-info-bar.html) · T139 · 本轮只调整 Worker 下拉卡片的模型列

**示例会话的实际强度是 `xhigh`。** `example-interface-review` 的第 3 条会话启动时没有指定强度，Claude Code 回报了 `xhigh`。已用 240,000 个 token、窗口 1M。原来两处只看启动配置，未指定就写「默认」。改后收起时看见 **fable · xhigh　24%**，打开卡片看见模型版本和同一个强度。

### 两条并排看

桌面保留原有的 52px 栏头。中栏提醒收起时，和右栏 Worker 信息行共用 **31px** 高度，下边线贯通。右栏原为 37px，字号从 13px 调到 **12px**。中栏保留浅灰底、时钟、时间、提醒正文和展开入口，右栏保留原底色。两边都不加新的标记。

- 中栏有多条提醒，仍能点「还有 N 个」。长提醒可展开读全文。展开后或结束说明另占一行时，只让中栏增高。没有提醒时直接显示 Thread，不留空槽。
- Worker 左侧保留状态图标、状态和时长。右侧是一个按钮，模型简称与实际 Effort 之间用间隔号，百分比与前文留 10px 空隙，略深、等宽数字。取消「上下文」、小进度条、阈值刻度和「将换新会话」。调整只影响这一行。
- 长模型名优先省略尾部，保留可读的状态、Effort 和百分比。出现停滞、等待后台任务、异常说明或手机打断操作时可在主行下面继续显示，不能截掉这些信息，也不撑高中栏。手机的单行高度取 33px，给两边的按钮各留 32px 触控高度。手机的中栏和 Worker 分开显示，原型窄屏上下排放用于比较。
- 点面包屑中的 Worker 名字，或点右侧整组读数，仍打开同一张卡片。读屏能听到模型版本、Effort 和「上下文 24%」，视觉上省掉的说明词不影响理解。

### 按实际回报显示

| 当前会话 | 收起的 Worker 读数 | 下拉卡片 |
| --- | --- | --- |
| 示例会话 | `fable · xhigh　24%` | `fable-5-2`、四格亮起的强度图和 `xhigh`，Context 为 `24% (1M)` |
| 已超过 400K，预计下次派活换会话 | `fable · xhigh　41%` | 保留 400K 刻度、完整进度条和预告，解释直聊是否延续原会话 |
| 指定了 high，实际回报 xhigh | `fable · xhigh　24%` | 显示 `xhigh`，不加「默认」或「已指定」 |
| 没有回报强度，即使启动时指定了 high | `fable　24%` | 写「Effort 未知」，不画强度图 |
| 只有 token 数，缺百分比 | `fable · xhigh` | 保留已用量，Context 留「—」，不推算占比 |
| 尚无任何读数 | `fable` | 「Effort 未知」「暂时没有读数」。模型简称仍能点开 |
| 明确回报占比为零 | `fable · xhigh　0%` | 如实显示 0% |

收起时，带数字版本的 Claude 常用系列仅显示 `fable`、`opus`、`sonnet` 或 `haiku`。其余模型沿用既有短名，缺模型时用 Agent 名称。

### 下拉卡片的模型列

第一行是 Agent 图标和带版本的模型名。第二行左对齐放信号条和 Effort，两者始终在一起。没有回报时，第二行只写「Effort 未知」。新档位直接显示回报的文字，只有能确定等级才画信号条。完整模型 ID 仍在下方的 Agent 行。

模型列让出约 42px，分给 Context、Total 和 Last。三列的值和模型名对齐，Last 的「4 分 10 秒前」在标准桌面卡片上能一行读完。卡片沿用 416px 宽度上限。手机仍按原有宽度切换成两列或一列，模型名与强度保持上下排列。

读旧会话时，顶部与卡片仍指向当前会话。切换后只显示新会话的读数。没有当前会话时不把上一条的读数填进来。卡片沿用 [A20-3 的四列和操作](../2026-12-20-title-dropdowns/index.md)，保留换会话的条件、回执、预告、认证提醒及橙黄色归档图标。原型可切换状态、展开提醒、打开和关闭卡片，图标及换会话操作只展示位置。

### 验收

1. 用示例会话打开两个入口，均能看见实际的 xhigh。即使没有强度或百分比，也没有空分隔符、虚构数值或失去入口。
2. 桌面并排时，正常收起的两条底线对齐。开合长提醒、移除最后一条提醒不改变右栏高度。390px 下，即将换会话的例子仍为一行。
3. 自动换和手动换的说明都能在卡片里找到。手机当前步骤和打断、桌面停滞与后台任务等待、历史阅读位置不受影响。
4. 从名字和信息栏打开卡片，信号条与 xhigh 都在模型名下。416px 卡片的示例中，Last 的分钟和秒同排，390px 手机上模型列与 Context 互不遮挡。

## Tech Design

### 数据与接口

当前会话已有实际强度。只在 `packages/http/src/coordinators.ts` 的 `CoordinatorWorkerObservation` 增加必有字段 `observedEffort: string | null`。当前会话最近一次启动回报什么就传什么。无当前会话、无观测或本次启动没有回报都传 `null`。适用于详情、概况中的 `workerStates` 和 `archivedWorkerStates`。保留登记信息 `effort` 的原义，避免把实测档位写回配置。

实施时将 `API_VERSION` 在最新版本上加一。沿用现有读取与推送刷新，不新增轮询、请求、表字段、Dispatcher 协议消息或 Agent 启动参数。只显示启动时 Agent 回报的有效档位，不能据此声称观测到了每次推理所用的计算量。

### 范围

本稿调整 Worker 详情的两个读数和中栏提示条的尺寸。Worker 列表、名字悬停、Thread 的创建记录仍展示登记配置，Coordinator 标题菜单保留自己的展示规则。启动选择、会话切换逻辑及调度不变。当前中栏只有 `ReminderBar` 承载定时提醒，截图里带「展开」的正是这条。无需增加第二个 Scheduler 组件。

> 以上为本次送审的决定。批准后如需偏离，先请用户确认。以下为实施细节，可按代码实际调整并记录原因。

### 现状与改法

1. **采集已完成。** Claude 的 `apps/dispatcher/src/agents/claude/applied-effort.ts` 读取 `getSettings().applied.effort`。Codex 用 `opened.reasoningEffort`，Antigravity 在选中的模型带强度时上报。`packages/sessions/src/ingest.ts` 每次收到 `session.started` 写入 `event.payload.effort ?? null`，`reads.ts` 已返回 `observedEffort`。示例会话的登记与会话配置均为空，副本中 `observed_effort` 为 `xhigh`。
2. **把观测带给 Web。** `apps/server/src/domain/coordinator-views.ts` 的 Router 已取这个值。Worker 在 `workerObservation` 内已按 `registration.currentSession?.id` 查到 `observed`，在 `lastActivityAt` 旁补 `observedEffort: observed?.observedEffort ?? null`。按原有摘要和刷新机制传递变化。同步 `apps/server/src/http/api-contract.ts`、`packages/connection/src/version.ts`，执行 `pnpm api:contract --record --base HEAD` 追加版本指纹。按项目规则单独提交 HTTP 契约改动并说明原因。
3. **区分实际和登记。** 以下路径相对 `apps/web/src/`。`lib/coordinator-view.ts` 的 `UNSEEN` 补 null。`storybook/coordinator/project.ts` 在拆登记时剔除新字段，构建观测时明确返回它，`build.ts` 等构造点同步。换会话不沿用上条观测。不要用默认档位、角色设置或 `sessionEffort` 的配置回退推断实际值。
4. **两个入口用同一值。** 在 `lib/coordinator-work.ts` 收窄 `workerInfoLine`，只返回简称、实际强度和可空的百分比。按完整匹配识别形如 `claude-fable-5-2` 的系列名，保留带特殊后缀的型号。沿用 `workerModel` 的模型名和缺省 Agent 名，不改它与 `workerFacts` 给列表、悬停和创建记录的配置文案。`features/coordinator/WorkerCard.tsx` 的 `ModelFace` 使用同一实际强度，`noEffort="Effort 未知"`。保留 `workerContextCard`、`switchFeedback` 和 `SessionFacts` 的卡片行为。
5. **只移除小进度条。** `WorkersColumn.tsx` 的 `.wk-cfg` 按字段是否存在拼接子项。百分比只读 `contextUsage.percent`，用非空判断保留零。按钮的可访问名称示例为「查看 Worker 信息，fable-5-2，Effort xhigh，上下文 24%」。保留展开状态、焦点与关闭行为。移除 `.nx`、`.cbar` 和已无调用的紧凑绘制分支，`SessionFacts.tsx` 中只读大进度条及 Coordinator 的阈值控件继续使用各自样式。
6. **对齐下边线。** 在 `features/coordinator/coordinator.css` 给 `.rmd-row` 和 `.wk-cfg` 共用 26px 最小行高。两容器各上下 2px、底线 1px，合计 31px。右栏沿用左右 16px，文字 12px/18px，图标 14px。正常主行不折行，状态和模型所在的弹性区域设 `min-width:0`，只给可省略的文字截尾，强度和百分比独立不缩。额外的告警和操作能自然增高。在 `mobile.css` 将共用行高改为 32px、上下留白归零。保留 `.rmd.open`、结束说明、滚动上限和 `ThreadColumn.tsx` 的实际溢出检测，不用脚本测量并同步左右高度。

### Worker 卡片样式

在 `features/coordinator/title-menu.css` 用 `.crd .wk-card .session-facts` 限定作用域。复用 `ModelFace` 已有的图标、`.model-name` 和 `.model-power`。前两项排进 `auto minmax(0,1fr)` 两列，强度组用 `grid-column: 1 / -1` 另起一行，与图标左边对齐。模型名行高 20px，两行间隔 1px，强度行用 12px/18px 和次级文字色。特别长的型号在第一行所在区域自然换行，强度组随它下移。

仅在 `@container facts (min-width: 367px)` 下，把 Worker 四列调整为 `minmax(0,1.7fr) 1.25fr 1fr 1.4fr`，列间距 10px。384px 内容宽度下各列约为 112、83、66、93px。更窄的两列、单列规则照旧。保留长时长自然折行。Coordinator 标题菜单和模型选择器不受影响。

### 实施与验证

- [ ] 先在 `apps/server/test/coordinator-session-facts.test.ts` 复用已有的启动事件模拟，配合 `coordinator-clocks-api.test.ts` 的 Worker 读取方式。覆盖空配置实际 xhigh、配置和观测不同、恢复时新回报覆盖和缺回报清空、换会话、归档无当前会话。验证首次读取和后续只变观测的概况更新。先看到失败，再补契约、映射和指纹。
- [ ] 用 `apps/web/test/coordinator-fake-contract.test.ts` 对照真假 Server 的字段归属。更新 `coordinator-work.test.ts` 中信息栏的预期结果，把阈值和换会话的断言留在卡片测试。用固定种子的属性测试覆盖缺失组合、零值及特殊型号，确保无多余分隔符、不从 token 数或配置补值。
- [ ] 接入两个入口，调整 `coordinator.css`、`mobile.css` 和 `title-menu.css`。更新 `CoordinatorPages.stories.tsx` 中依赖「上下文 41%…将换新会话」的按钮定位，按新的可访问名称打开，仍检查卡片里的预告和手动回执。复用提醒开合、历史阅读、等待和手机打断的相关故事，按需要更新 `CoordinatorSessionPaging`、`CoordinatorMobileFlow`。保持计时用假时钟。
- [ ] 同步 `kb/docs/server-api.md`、`kb/docs/glossary.md` 与 `kb/docs/coordinator/ui/02-work.md`、`03-workers.md`。在相应包先跑受影响的测试，收尾依次按项目规则跑 `pnpm test:remote unit --changed`、`pnpm test:remote stories`。按可靠性清单核对假 Server 与辅助代码（R1）、共享显示规则（R7）、阅读位置与提醒实际截断检测（R9、R10）。桌面和 390px 各看一张图，细节交给用户在浏览器审阅。
