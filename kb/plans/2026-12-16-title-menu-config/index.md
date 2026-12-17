---
created: 2026-12-16
tags:
  - web
  - coordinator
  - server
  - dispatcher
---

# 工作页的标题菜单：当前会话的实际情况，和开工面板同一套配置显示

设计稿：[mockups/title-menu.html](mockups/title-menu.html)，可以点。开工面板的 plan：[2026-12-16-start-options](../2026-12-16-start-options/index.md)。

## PRD

### 背景

开工面板已经按 Coordinator、Worker 两组显示配置。开工以后点工作页的标题，看到的还是旧的一版：满是「Router」，每个 role 一段折叠的文字，会话只写「第 1 条 session」，看不出它现在用的是什么 effort、Context 用了多少、多久没动静了。

### 目标

点开标题就知道：这个 Coordinator 在哪、当前会话实际怎样、用的是哪份配置、哪些和文件不一样。

### 功能与交互

**第一行**：项目 · 设备 · 目录。右边「改名」和「End」，已经 End 的只有「Reopen」。End 是红色文字，和旁边的操作一样带下划线，悬停时浅红底，点了仍先确认。

**当前会话**

| 项 | 显示 |
|---|---|
| 模型 | 名字和具体的 effort。配置没写 effort 时，写 Agent 实际用的那一档，不写「默认」。不知道时写「effort 未知」 |
| Context | 已用的百分比，括号里是窗口大小：100 万写 1M，其他用 K（400K）。还没有数据时写「还没有」 |
| Total | 从这条会话开始算到现在，空闲的时间也算在内 |
| Last | 从它上一次收到或发出消息算起，精确到秒，每秒更新 |

- ⓘ 里写它是第几条会话、两个时间怎么算、换会话是什么意思。
- 右边「换一条会话」。要求过了就不再显示按钮，这一行写「当前会话，下一批话会送进新的一条」。没换成时，下面用红字写原因，按钮留着可以再试。
- 还没开始：写「还没有会话，说第一句话就会开一条」。已经 End：写「最后一条会话」，Total 停在 End 的时候，不显示 Last。
- 用 Claude API 的 Coordinator，模型后面写「用 Claude API」。用订阅的不写。

**配置**

- 一行写来自哪份文件，ⓘ 说明两份文件的关系、为什么用这一份、重新读取会怎样。右边「重新读取」。文件写错、读不到时直接写出来。
- Coordinator、Worker 两组，和开工面板是同一套组件，都只能看：模型、读项目、Worker 中途通知、Guidelines；Worker 的模型、Roles。
- 和文件不一样的项变蓝，写「开工时选的」或「中途改的」。有中途改动时出现蓝底提示：改了几项、哪几项，重新读取会取消。
- 当前会话用的和设置不一样时（中途改了模型或读项目），在那一项旁边写清楚，换一条会话后才按新的来。
- 有配置文件之前开的 Coordinator：写「这是有配置文件之前开的，用的是当时的设置」，按钮是「改用配置文件」。

**用词**：这个菜单、改名和 End 的确认、Thread 里跟着菜单出现的两句（要求换会话、重新读取取消了哪些），都说 Coordinator，不说 Router。

**不再显示**：role 的 instructions 和行为（可编辑、独立检查等）、没用上的那份文件、「Claude 订阅」。

**开工面板跟着变的**：「收起」留在「展开」原来的位置；窄的时候 role 名字和模型在同一行；只读的 role 用到 Codex 时多一句提醒。

### 不做的事

- 不在菜单里改配置，不写回文件。
- 菜单以外的「Router」留给 #125。
- 不发布到 live。发布要更新 Server 和 Dispatcher，会停掉正在跑的会话，另外问用户。

### 验收标准

1. 配置没写 effort 时，菜单显示的档和 Claude 会话记录里的一致。
2. Context、Total、Last 正确；Last 每秒走，它回了话就归零。
3. End 是红色带下划线，悬停有浅红底，点了先确认。
4. 配置的两组和开工面板长得一样。中途改一项后变蓝、出现提示，重新读取后消失。
5. 菜单、改名、End 的确认里没有「Router」。
6. 390 像素的手机，1024、1280、1440 像素的桌面都没有横向溢出。

## Tech Design

### 方案

- **实际 effort 问 Claude 要**。配置没写时 Vibench 不传 effort，用哪一档由 Claude 定，同一个模型会不同：实测 Sonnet 5.5 不加载用户设置是 medium，加载时是 high。Coordinator 默认不加载，可以读项目时加载，Worker 总是加载。所以每次启动会话、报「已启动」之前，Dispatcher 用 SDK 的 `getSettings()` 取 `applied.effort`。不发消息，几毫秒有答案。否决：在 Web 里写死默认档（会错）；读会话记录文件（要等第一条回复，又多碰一种文件格式）。
- **问不到不影响启动**：旧版 Claude、没答复、答复认不出来，都当作不知道。和 MCP 状态的查询同时进行，最多等 1 秒。
- **Codex 用握手时给的 `reasoningEffort`**，同一个字段。
- **开始时间用 Coordinator 登记会话的时间**，不用会话自己的 `startedAt`：后者是进程最近一次启动，空闲释放后恢复会变。
- **上次活动取四个时间里最晚的**，和停滞判断同一条规则，提成一个函数共用。
- **秒数在浏览器里走**，不额外请求。会话一有变化，现有的推送就会更新全貌。
- **配置的显示抽成一套组件**，开工面板和菜单都用它；菜单不另写列表。

### 数据变动

会话表末尾加一列 `observed_effort`（可空的文本）：设备库 `as_sessions` 和 Server 的 `as_replica_sessions` 各一个只加列的迁移。旧行是 NULL，会话下次启动后才有值。

### 接口变动

- 协议 32 → 33（D26）：副本的会话行多一列，Server 按列逐项核对，旧设备推来的行会被拒，所以要升版本。消息本身不变。
- 设备内部的 `session.started` 加可选的 `effort: string`。`SessionState` 加 `observedEffort: string | null`。
- HTTP `CoordinatorRouterVNext.session` 加：

  ```ts
  startedAt: string;
  lastActivityAt: string | null;
  observedEffort: string | null;
  contextUsage: (ContextUsage & { at: string }) | null;
  ```

- `API_VERSION` 121 → 122（121 先被「取消还没送出的消息」用掉）。

### 风险与待定

- `getSettings()` 在 SDK 0.3.283 的代码里有，类型里没声明。升级 SDK 或 Claude Code 后要复查，写进 `kb/docs/claude-code-behavior.md`。
- 会话中途模型或 effort 变了（用户改了自己的 Claude 设置），这里仍是启动时的值。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `apps/web/src/features/coordinator/TitleMenu.tsx` 是菜单、改名和 End 的确认，`PreferenceSection.tsx` 是配置。桌面和手机共用。
- 开工面板的显示都在 `features/deck/StartOptions.tsx`，样式在 `start-composer.css`，前缀是 `.dk .dk-so-`，离开 Deck 就不生效。
- `packages/sessions` 的 `ingest.ts` 把 `session.started` 的 model 记成 `observedModel`，`observedEffort` 照它的路走。
- `apps/server/src/domain/coordinator-views.ts` 的 `coordinatorRouter` 给出 `router.session`。

### 逻辑变动

- **Dispatcher**：`agents/claude/applied-effort.ts` 问并解析答复；`sdk-driver.ts` 在初始化后和 MCP 状态一起问；`codex/driver.ts` 带上 `reasoningEffort`。
- **会话包**：`runner-events.ts`、`ingest.ts`、`schema.ts`、`reads.ts`、`types.ts` 和设备库迁移。
- **Coordinator 包**：`workers/stall.ts` 的 `latest` 换成导出的 `lastActivityAt`。
- **Server**：迁移，`coordinatorRouter` 给出四项。
- **Web**：
  - `features/coordinator/preference.tsx` 和 `preference.css`：ⓘ 说明、来源行、Coordinator 和 Worker 两组的行、Guidelines、Roles。前缀换成 `.crd .pf-`，两处都在 `.crd` 下。
  - `lib/session-facts.ts`：Context、Total、Last、effort 怎么写，都是纯函数。
  - `lib/start-preference.ts`：来源多一种「运行中」的说法。`lib/running-preference.ts`：覆盖项的名称和汇总、设置和当前会话不一样时的提示、旧 Coordinator 的设置。
  - `TitleMenu.tsx`、`PreferenceSection.tsx` 按设计稿重写，样式在 `title-menu.css`。
  - 菜单的角色从 `menu` 改成 `dialog`：里面主要是说明和能展开的按钮，`menu` 只该放菜单项。
  - 排版看菜单自己的宽度：不超过 560 像素时会话分两栏、role 的名字和模型同一行；不超过 290 像素（1024 宽的窗口里菜单只有 278）时每项先写名字再写值。
  - 会话换完以后不留「已记下」那句，由「当前会话」那一行自己说。
  - 假 Server 给出新的四项。
- **文档**：`kb/docs/server-api.md`、`dispatcher-protocol.md`、`dispatcher-internals.md`、`claude-code-behavior.md`、`coordinator/ui/02-work.md`、`storybook.md`。

### 实施步骤

- [x] 协议 33 和示例消息
- [x] 会话包：事件、列、设备库迁移
- [x] Dispatcher 问实际 effort
- [x] HTTP 类型、Server 的迁移和输出、`API_VERSION`
- [x] Web：共用组件、开工面板换用、菜单
- [x] 故事、文档
- [x] 收尾检查和实际页面验证

### 测试与验证

- **Dispatcher**（`bun test`）：答复里有 effort、没有、报错、一直不答复、没有这个方法，五种都能启动；Codex 带上 `reasoningEffort`。
- **会话包**：`session.started` 的 effort 进库；旧行是 NULL；设备库迁移后和直接建表一致（现有的 `device-store.test.ts`）；副本对照测试。
- **Server**：`router.session` 的四项，会话换了以后跟着换；空闲释放后恢复，开始时间不变。
- **规则**（Web）：窗口大小的写法、秒数的写法（property test：读回来等于原来的秒数）、effort 的三种情况、覆盖项的名称。
- **故事**（Chromium）：菜单的各种情况，End 的确认，开工面板的原有故事。
- **实际页面**：`pnpm stack` 起真实的 Server、Dispatcher 和 Claude（Sonnet），开工、和 Claude 的会话记录核对 effort、看 Last 归零、换会话、中途改一项再重新读取。手机 390，桌面 1024、1280、1440 宽截图。
