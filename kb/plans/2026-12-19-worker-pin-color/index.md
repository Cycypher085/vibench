---
created: 2026-12-19
tags:
  - web
  - coordinator
  - workers
  - design
---

# 置顶 Worker、给 Worker 设颜色、头部显示上下文占用、点名字看 Worker 的信息

状态：**已定，可以开工**。来自 `kb/todo.md` 2026-12-15 那一条（含维护者「模型、Effort 和 Context 一起显示，单独占一行」的补充）。用户 2026-12-19 评审了原型，下面 8 条全部按推荐定下（Coordinator Q9–Q16），已写进 PRD 和 Tech Design。原型：[mockups/worker-pin-color.html](mockups/worker-pin-color.html)，用浏览器打开，第 1 节桌面和第 2 节手机都能点，第 3 节是上下文的几种情况，第 4 节是色板；实现以本 plan 为准，原型里的 `title` 悬停提示、共用的会话内容是原型的简化。

评审定下的：

1. **信息放在面包屑下面固定的一行**：左边状态和多久，右边「模型 · Effort · 上下文 41%」，放不下时右半换到下一行。不放输入框旁边：那里都是动作，这一行写的是 Worker 本身的事实；手机上这个位置本来就是状态行，桌面照手机改。
2. **颜色只改名字的字色**，不加色点、底色。色板：蓝、青、绿、紫、品红，加「默认」（正文色）。
3. **Thread 里所有 Worker 的名字改成正文色加下划线**，没设颜色的也一样（原来统一是蓝色）。
4. **置顶的入口**：桌面在列表行上（悬停或键盘焦点时出现图钉）和信息卡里；手机只在信息卡里。置顶组按置顶的先后排，先置顶的在上，不能拖。
5. **会话顶部原来那一块拿掉**，内容搬到那一行和信息卡；会话顶部只留手上的 Task 和出错、认证不符这类警告。
6. **换会话的线只显示接口给的数，不改规则**。现在的代码是 advisor 固定 40 万 token（`kb/todo.md` 记的「30 万和窗口 60% 取小」不是现状），Server 配置的 `switchTokens` 设了会同时改 Router 和 advisor 的线。用 20 万窗口模型的 advisor 到不了这条线，卡里写明不会因为用量换。
7. **信息卡里的 token 数用「万」写**（「41 万 / 100 万 token」）；Coordinator 标题菜单里 Router 的「410,000 token」这次不改。
8. **置顶和颜色存在 Server 上 Coordinator 的 Worker 记录里**：刷新、换到手机都还在；同一台主机的所有登录账号看到的一样；Router 看不到这两项。

## PRD

### 背景

有些 Worker 是常驻的（例如专门讨论新功能的 `new-feature-discussion`），用户常要直接点进去谈。Workers 列表只按状态分组，它的位置随状态变，每次都要找。进了会话，名字、模型、状态、上下文用量都在会话最顶部，对话一长就要翻到头才看得到；advisor 用到多少会换会话、什么时候换，也只在顶部一句话里。

### 目标

常驻的 Worker 固定在列表最上面，一眼认得出；进了任何 Worker 的会话，不翻页就看得到它的状态、模型、Effort 和上下文占用，点名字就能看全它的信息、改颜色、置顶。

### 功能与交互

**一、置顶**

- Workers 列表最上面多一组「置顶」（组名前一个图钉）。置顶的 Worker 不论什么状态都在这一组，行的样子和别的组一样，状态图标、第二行、右边的时间照常，下面的状态组里不再重复出现。
- 置顶组里按置顶的先后排，先置顶的在上。
- 桌面：鼠标移到一行上（或键盘焦点在这一行），右边的时间换成一个图钉按钮，点了置顶；在置顶组里的是「取消置顶」。悬停提示写「置顶」「取消置顶」。
- 信息卡右上角一个按钮「置顶」/「取消置顶」，桌面和手机都有。手机只有这一个入口。
- 取消置顶后回到它按状态该在的组。
- 归档就取消置顶：被归档的 Worker 只在「已归档」里；重新启用后回到它的状态组，不回置顶组，要置顶得再点一次。归档的 Worker 不能置顶，信息卡上那个位置写「已归档，不能置顶」。
- 置顶只影响用户看到的列表，不影响 Coordinator 怎么用、归不归档它。

**二、颜色**

- 在信息卡的「名字的颜色」里选：默认、蓝、青、绿、紫、品红，点一下立即生效；选「默认」就是恢复。下面一行小字：「用在 Workers 列表、这里的标题、Thread 里提到它的地方和 Artifacts 的分组。」
- 颜色只上在名字的字上：Workers 列表的名字、面包屑和信息卡标题里的名字、Thread 里提到它的名字（回复里的链接、调用行、交回行里的名字）、Artifacts 按 Worker 分组时的组名、手机进展里的 Worker 标签。状态图标不跟着变色。
- Thread 里 Worker 的名字不再统一是蓝色：设了颜色的用它的颜色，没设的是正文色；都带下划线，看得出能点。
- 每种颜色在浅色和深色主题下各有一个值，对白底和行悬停的底色都不低于 4.5:1（原型第 4 节）。不用琥珀（等你）和红（出错）。

**三、面包屑和下面那一行**

- 进到一个 Worker 后，栏头是「Workers › 名字 ⌄」。名字用它的颜色，后面的 ⌄ 和中间栏标题的一样，表示点了有东西。
- 栏头下面固定一行，不随会话滚动：
  - 左边：状态图标、状态和多久（「等你回答 · 16 天 3 小时」）；停滞时后面接琥珀色的「停滞 · 15 分钟没有输出」，等后台任务时接「等后台任务 · 12 分钟」，和现在会话顶部写的一样。
  - 右边：「opus-5-5 · high · 上下文 41%」，百分比后面一根小进度条；advisor 的进度条上有一道竖线标出换会话的线。右半整块是一个按钮，和点名字一样打开信息卡。
  - 下一条话会进新会话时（advisor 过了线、要求过换会话、缓存过期、会话坏了），右边多一段「· 将换新会话」，比旁边的字深一点。为什么、什么时候换写在信息卡里。
  - 还没有读数时写「上下文 —」。只有 token 数、没有百分比时写「上下文 12.4 万 token」。
  - 放不下时右半换到第二行，靠右。
- 手机：位置不变（现在的状态行），右边多出模型 · Effort · 上下文；在工作的 Worker 第二行是正在做的一步，最右边是「打断」。
- 回合结束后这一行跟着更新，不用刷新。
- 看以前的会话时，面包屑多一段「› 会话 1」；这一行和信息卡说的是 Worker 现在的样子（当前会话的用量）。底部照旧是「这是以前的会话……」和「去当前会话」。

**四、信息卡**

点面包屑里的名字或那一行的右半，在栏头下面展开一张卡（桌面左对齐、宽约 384；手机占满栏宽）。点外面或按 Esc 关掉。会话滚到哪里都能点到。

- 标题：名字（它的颜色）、角色；右上角「置顶」/「取消置顶」。
- 名字的颜色：六个色块，选中的有一圈，后面写选中的颜色名。
- 上下文：大字百分比；一根进度条，advisor 的条上标出「换会话的线 · 40 万」；一行「41 万 / 100 万 token · 3 分钟前更新」；然后是规则，按情况写一种：
  - advisor，没到线：「用到 40 万 token（窗口的 40%）以后，Coordinator 下次给它派活、或你在 Coordinator 栏 @名字 时，会换一条新会话，带着简报接着做。在这里直接对它说话不会因为用量换。」另起一句：「另外，隔得久了、提示词缓存过期时，用量只要超过 3 万 token，下一条话就会换，直接说也算。」
  - advisor，过了线：开头加粗「已过 40 万 token 的线。」后面同上第一句。
  - advisor，窗口比线还小：「这个模型的窗口只有 20 万 token，比换会话的线（40 万 token）还小，所以不会因为用量换。」加缓存那一句。
  - 缓存已过期、要求过换会话、会话坏了：加粗写原因，接「下一条发给它的话会进一条新会话，带着简报。」（缓存过期的加「直接说也算」）。
  - 不是 advisor：「它不会因为用量自动换会话，只有 advisor 会。会话坏了、恢复不了时才换。」
  - 还没有读数：「它的第一个回合结束后会有读数。」加上它会不会换的那一句。
  - 已归档：「已归档。重新启用后接着用这条会话。」
  - advisor 还能要求换的，规则下面一个「换一条会话」，旁边灰字「下一条发给它的话进新会话，带着简报」。点了以后规则换成「已要求换会话……」，按钮不再出现。
- 配置：会话（只有一条时写「会话 1（当前）」，多条时是下拉，换掉的写「会话 1 · 已换（上下文用得多了）」，选了就去看那一条）、Agent（Claude · Claude 订阅；认证方式和预期不符时这里也写）、模型、Effort、目录（是 worktree 的标出来）。
- 卡里的数字和规则都按 Server 实际用的阈值写，Server 配置改了，卡跟着变。

### 不做的事

- 任意取色、给颜色改名、给名字加底色或色点。
- 拖动调整置顶的顺序；置顶组折叠。
- Workers 列表的行上显示上下文百分比。
- Router（Coordinator 本身）的上下文显示和标题菜单里的写法。
- 改 advisor 换会话的规则或阈值。
- 手机进展区里 Worker 标签的排序（只跟着变颜色）。
- 「放大」时中间栏头部的 Worker 那一段（放大还没做）。

### 验收标准

- 置顶的 Worker 不论什么状态都在最上面那一组，状态图标和第二行照常，不在下面的状态组里重复出现。
- 能取消置顶，取消后回到它按状态该在的组。
- 置顶组按置顶的先后排。
- 置顶的 Worker 被归档后只在「已归档」里；重新启用后不在置顶组。
- 颜色能改、能恢复默认；列表、面包屑、信息卡标题、Thread 里的名字、Artifacts 分组都跟着变；状态图标不变色；浅色和深色主题下都看得清。
- Thread 里没设颜色的 Worker 名字是正文色带下划线，不是蓝色。
- 刷新页面或换到手机上，置顶和颜色都还在。
- 会话滚到任何位置，栏头下面那一行都看得到状态、模型、Effort 和上下文百分比，回合结束后会更新。
- 会话滚到任何位置，点面包屑里的名字或那一行的右半都能打开信息卡，在卡里改颜色、置顶、看信息。
- 信息卡写出占用、换会话的线和什么情况下换；不会因用量换的 Worker 也写明；显示的线和程序实际用的一致（改 Server 配置后跟着变）。
- 下一条话会进新会话时，那一行有「将换新会话」。
- 桌面上会话滚到任何位置都能直接点「交回」，也看得到 Worker 的状态。
- 看以前的会话时，面包屑写着是第几条会话。

## Tech Design

### 方案

置顶和颜色是 Worker 登记上的两个字段，由 Coordinator 包存、Server 给一个改它们的接口、页面只读写这两个字段；换会话的线由 Coordinator 包按它自己用的 `ctx.limits` 随 Worker 一起给出，页面不写死任何阈值。页面上新增一行固定的 Worker 信息和一张信息卡，替换会话顶部那一块；Worker 名字的颜色只在一个组件里上（`WorkerName` 和它的同类），别处传名字就行。

关键决策：

- **存在 `crd_workers` 上**，不另开表、不放浏览器：todo 要求换到手机还在；一个 Worker 一行，置顶的先后用时间。备选「按用户存」现在没有第二个用户，用不上。
- **置顶存时间 `pinnedAt`**，不存布尔：顺序要按置顶的先后，时间同时给出顺序。
- **归档时在同一个写里清掉 `pinnedAt`**（`archiveRegistration`），重新启用不恢复。
- **颜色存色板的键**（`blue` 等），不存色值：浅深两套值和以后调色都只在 Web。Server 只认这五个键，别的值拒绝。
- **阈值随 Worker 给**：`contextSwitch: { tokens, cacheTokens } | null`，只有 `fullContext` 的 Worker 有，值就是 `switchForInput` 比较时读的 `ctx.limits.advisorSwitchTokens`、`advisorCacheSwitchTokens`。备选「整个 Coordinator 给一份 limits，页面判断谁适用」会让页面重写「谁会换」的规则。
- **这两个字段不给 Router**：Router 的 `list workers`、`read <名字>` 不带它们，也不出现在简报里。
- **名字的颜色用一个 data 属性 + CSS 变量**：`WorkerName` 等画名字的地方读 Worker 的 `color`，加 `data-wc="blue"`；`coordinator.css` 里每个键一条规则，浅深两套 `--wc-*` 变量。Thread 的 `.wref` 默认色从 `--blue` 改成 `--text-1`，下划线用当前色的 40%。

### 数据变动

`crd_workers`（`packages/coordinator/src/schema.ts`，Server 的迁移在 `apps/server/src/db/schema.ts` 那份上生成）加两列，都可空、默认空，旧行不用回填：

| 列 | 类型 | 含义 |
|---|---|---|
| `pinned_at` | text，ISO 时间 | 用户置顶的时刻；空是没置顶。归档时清空 |
| `color` | text | 色板的键：`blue`、`teal`、`green`、`violet`、`magenta`；空是默认 |

### 接口变动

- `@vibench/http`：
  - `CoordinatorWorkerRegistration` 加 `pinnedAt: string | null`、`color: WorkerColor | null`、`contextSwitch: { tokens: number; cacheTokens: number } | null`；`type WorkerColor = 'blue' | 'teal' | 'green' | 'violet' | 'magenta'`（用 `Open<…>` 包，接住以后加的颜色）。
  - 新请求 `PATCH /api/coordinators/:id/workers/:name`，body `{ pinned?: boolean; color?: WorkerColor | null }`，至少一项；回 `{ worker: CoordinatorWorkerRegistration }`。归档的 Worker 收到 `pinned: true` 拒绝（`409`，`code: 'worker_archived'`）；没有这个 Worker `404`；颜色不认识 `400`。已结束的 Coordinator 也能改（只是显示）。
  - 改了 Worker 的登记照常经 Coordinator 的变化通知推给页面（`onChange`），页面按现有的补读拿到新值。
- `packages/coordinator`：`setWorkerDisplay(id, name, { pinned?, color? })` 命令（经 `store.ts` 写，`ctx.changed` 登记通知，不记 Thread 条目、不叫醒 Router）；`workers`/`worker` 读取带上三个新字段。
- `API_VERSION` 加一，`apps/server/src/http/api-contract.ts` 同步，根目录 `pnpm api:contract --record --base HEAD`。

### 风险与待定

- **阈值的来源有个怪处**：`packages/coordinator/src/context.ts` 里 `advisorSwitchTokens: host.switchTokens ?? DEFAULTS.advisorSwitchTokens`，Server 配置设了 `switchTokens`（Router 的线）时 advisor 的线也跟着变。用户定了这次照实显示、不改规则（Q14）；`contextSwitch` 必须读 `ctx.limits.advisorSwitchTokens`，不要自己再算一遍。
- **`percent` 不一定等于 `usedTokens / windowTokens`**：它按各 Agent 自己终端上的算法换算（glossary「context 占用」）。进度条和大字都用 `percent`；换会话那道线的位置用 `tokens / windowTokens`，两者可能差一两个点，能接受。`windowTokens` 为空时不画线，卡里只写 token 数。
- **会动到正在改的文件**：`WorkersColumn.tsx`、`parts.tsx`、`coordinator.css`、`mobile.css`。动工前看一眼主分支上有没有同时在改这几处的工作（todo 提到的「Worker 工具调用过程」已做完，「长消息折叠」要确认）。
- **Thread 名字改色会让 `test/coordinator-redraw.test.tsx` 的重绘次数变**：颜色从 `LiveWorkers` 读，改颜色只该重画带这个名字的块；不要把颜色表放进每个块都读的 context。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- 列表、面包屑和会话顶部都在 `apps/web/src/features/coordinator/WorkersColumn.tsx`：`WorkerList` 按 `workerGroups`（`apps/web/src/lib/coordinator-work.ts`）分组；`WorkersColumn` 的栏头 `nav.bc` 里名字是不能点的 `span.cur`；`WorkerSession` 的 `.session` 开头依次是 `wd-name`（名字、角色、模型、`SwitchSession`）、「Worker 配置」（`providerLabel`、`ClaudeAuthObservation`）、「Worker 会话」下拉、出错说明、桌面的状态行 `status`（手机放在滚动区外面）、`workerSwitchNote`、手上的 Task。
- 手机的状态行（`.crd.mobile .wd-state`）已经固定在栏头下面，里面有「打断」和正在做的一步（`mob-activity`）。桌面的「交回」已在输入框上方（T13）。
- Worker 名字的悬停提示是 `parts.tsx` 的 `WorkerName` + `WorkerFacts`（`workerFacts` 给模型和上下文）；Thread 回复里的名字是 `.wref`，颜色 `--blue`（`coordinator.css`）。
- 用量说明 `workerSwitchNote`、能否换 `canSwitchWorker`、会话下拉的文字 `workerSessionOption` 都在 `coordinator-work.ts`。
- Artifacts 的分组 `artifactGroups` 在 `apps/web/src/lib/coordinator-artifacts.ts`，组名画在 `Artifacts.tsx` 的 `p.sec-sub`。
- 改 Worker 的已有接口：`apps/server/src/http/app.ts` 里 `/api/coordinators/:id/workers/:name/{interrupt,take-over,hand-back,switch-session}`；登记到 HTTP 的映射是 `apps/server/src/domain/coordinator-views.ts` 的 `workerView`。归档是 `packages/coordinator/src/workers/registry.ts` 的 `archiveWorker` → `store.ts` 的 `archiveRegistration`。

### 逻辑变动

- `packages/coordinator`：`schema.ts` 两列；`store.ts` 加 `setWorkerDisplay` 的写，`archiveRegistration` 同时清 `pinnedAt`；`commands.ts` 加命令（校验颜色、归档拒绝置顶）；`reads.ts` 的 Worker 读取带 `pinnedAt`、`color`、`contextSwitch`（`fullContext` 时取 `ctx.limits`）。Router 的工具读取（`list`、`read`）显式不带这三项。
- `apps/server`：`db/schema.ts` 同步两列并 `pnpm db:generate`（先读 `apps/server/AGENTS.md`「迁移」）；`app.ts` 加 `PATCH` 路由；`coordinator-views.ts` 的 `workerView` 映射三个字段；假 Server 的 Coordinator 投影（`apps/web/src/storybook/coordinator/project.ts`）同步，`test/coordinator-fake-contract.test.ts` 加样例。
- `apps/web/src/lib/coordinator-work.ts`：
  - `workerGroups` 先分出置顶组（`key: 'pinned'`，按 `pinnedAt` 升序，排除归档的），其余照旧。
  - 新 `workerInfoLine(worker)`：状态的话（沿用 `stateWords`、停滞、等后台任务）、`model`、`effort`、上下文的字（`41%`、`—`、`12.4 万 token`）、进度和线的位置、`将换新会话` 与否（`nextInputSwitch` 非空，或已登记要求而 Server 还没预报）。
  - 新 `workerContextCard(worker)`：卡里那几行的文字，按 PRD 列的情况各返回一种；把 `workerSwitchNote` 的内容并进来，删掉 `workerSwitchNote` 和会话顶部的那一行。
  - 数字写成万的小函数放 `format.ts`。
- `apps/web/src/features/coordinator/`：
  - `WorkersColumn.tsx`：栏头的名字换成按钮（带 ⌄），看以前的会话时多一段「会话 N」；栏头下面加固定的 `WorkerInfoLine`（桌面、手机共用，手机的「打断」和正在做的一步并进它的第二行，原 `wd-state` 删掉）；删掉 `.session` 开头的 `wd-name`、配置、下拉、`status`、`switchNote`；`SwitchSession` 和会话下拉搬进卡。列表行包一层，加图钉按钮（`HoverTip` 写提示，不写 `title`）。
  - 新 `WorkerCard.tsx`：卡本身，弹层用标题菜单的 `.menu` 样式和关闭方式（`menu-back`、Esc）；色块是 `role="radio"`。
  - `parts.tsx`：`WorkerName` 等画名字的地方带 `data-wc`；Artifacts 组名、手机进展里的标签也经它。
  - `coordinator.css`、`mobile.css`：色板变量和规则、`.wref` 默认色、那一行和卡的样式（原型里「这次新增和改动的样式」那段可以照搬）。桌面右栏的 `grid-template-rows` 加一行。
- `kb/docs/coordinator/ui/03-workers.md`：「列表」加置顶组，「进到一个 Worker」的头部、session 顶部按这次改写，⋯ 菜单那条换成信息卡；`kb/docs/glossary.md` 加「置顶（Worker）」「Worker 的颜色」两条。

### 实施步骤

- [ ] Coordinator 包：两列、命令、归档清置顶、读取带三个字段（含 `contextSwitch`），先写测试。
- [ ] Server：迁移、`PATCH` 路由、映射、接口契约和 `API_VERSION`。
- [ ] Web 逻辑：`workerGroups` 的置顶组、`workerInfoLine`、`workerContextCard`，先写测试。
- [ ] Web 界面：那一行、信息卡、列表的图钉、名字的颜色（含 Thread 的 `.wref` 改色）、删会话顶部那一块。
- [ ] 假 Server 和故事：置顶、改颜色、advisor 过线、非 advisor、看以前的会话、手机。
- [ ] 文档：`03-workers.md`、glossary；`kb/todo.md` 那一条由用户勾。

### 测试与验证

- Coordinator 包（`bun test`）：置顶写入和排序的时间；归档清掉 `pinnedAt`、重新启用不恢复；归档的拒绝置顶；颜色只收五个键；`contextSwitch` 只给 `fullContext` 的，值等于 `ctx.limits`（换一组 limits 造包，读出来跟着变）；Router 的 `list`、`read` 里没有这三项。
- Server：`PATCH` 的成功、`404`、`409`、`400`；改了以后推送通知、再读拿到新值；迁移在旧库上跑通（`pnpm migration:drill`）。
- Web 逻辑（`pnpm test test/coordinator-work.test.ts`）：`workerGroups` 置顶组不重复、按先后、归档的不进；`workerInfoLine` 和 `workerContextCard` 覆盖 PRD 列的每种情况（property test 可选：任意 Worker 恰好出现在一个组）。
- 故事（`STORIES=Coordinator pnpm test:stories`）：置顶和取消、改色和恢复、信息卡在会话滚到底时能打开、看以前的会话、手机信息卡。`test/coordinator-redraw.test.tsx` 照旧通过。
- 收尾：`pnpm test:remote unit --changed`、`pnpm test:remote stories`、根目录 `pnpm typecheck`。不碰会话逻辑和 Dispatcher，不需要对真实 claude 走 `verification-steps.md`。
- 用户在浏览器里看：浅色和深色主题下的颜色；手机上点名字打开卡、置顶。
