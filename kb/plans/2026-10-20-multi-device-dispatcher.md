---
created: 2026-10-20
tags:
  - plan
  - multi-device
  - dispatcher
  - onboarding
  - git
  - ssh
  - quota
---

# 多台 Mac 接入：子设备从主设备取代码执行 Issue

## PRD

### 背景

现在 Vibench 只在一台 Mac 上运行 Agent。用户还有另一台 Mac mini，登录着另一个 Claude Code / Codex 账号，想把它接进来分担 Issue：在手机上决定某个 Issue 交给哪台机器做，并且能看到每台机器的在线状态、装了哪些 Agent、各属于哪个账号、还剩多少额度。

新机器上一开始什么都没有，没有项目代码，可能也缺开发工具。代码只在登记项目的那台 Mac 上（主设备）。子设备要能从主设备把代码和开发所需的未跟踪文件（`.env` 等）拿过来，做完把分支推回主设备，由用户在主设备上合并。这一期全部点对点完成，不依赖 GitHub 等第三方服务。

调研过程见 [多设备调研](../notes/2026-10-20-multi-device-research.md)。调研阶段的 GitHub PR、平台准备流水线等方案已在评审中放弃，以本 plan 为准。

### 目标

- 一台全新的 Mac 执行一条命令就能接入，按检查清单补齐环境后即可承接 Issue。
- 设备页能看到每台设备的在线状态、Agent 及其账号、最近一次已知额度和环境检查结果。
- 启动 Issue 或执行 Plan 时可以选择设备。子设备自动从主设备取得代码，在其上开发，把任务分支推回主设备。
- 只用单台 Mac 的现有用法不受影响。

### 功能与交互

#### 角色

- **主设备**：项目登记时所在的那台设备，项目代码在它上面。一台设备可以是若干项目的主设备。现有项目的主设备就是它们现在绑定的设备，不需要迁移。
- **子设备**：在主设备之外执行某个项目的 Issue 的设备。同一台 Mac 对自己的项目是主设备，对别人的项目是子设备。
- 在子设备上启动该项目的任务时，主设备必须在线。

#### 设备管理页

导航里新增独立的设备页。

**设备列表**，每台设备显示：

- 名称。同名设备用一段短标识区分。
- 在线或离线，以及最后联系时间。
- 是哪些项目的主设备。
- Dispatcher 版本和升级状态。
- 就绪状态：待初始化、就绪，或有阻塞项（显示数量）。
- 正在运行的会话数。

只有一台设备时，列表就显示这一台，旁边放「添加设备」入口。

**设备详情**：

- **基本信息**：系统和架构、版本、在线状态、Claude 代理方式（具体地址，或「不走代理」）。
- **Agent 列表**：Claude Code、Codex 各一行，显示：
  - 是否安装、版本、是否登录。
  - 登录的账号，例如邮箱和订阅类型。拿不到时显示「账号未知」。
  - Claude 的保护状态。
  - 最近一次已知额度（见下文）。
- **检查清单**（见下节）。
- **作为主设备**：
  - SSH 地址：子设备连这台机器时用的地址，由用户填写，默认建议本机名加当前用户。
  - 远程登录是否已开启。
  - 已授权的子设备列表，每台可以撤销授权。
- **作为子设备**：对每台主设备显示访问状态（未授权、已连通、连接失败及原因），并提供「授权访问」按钮。
- **移除设备**。

设备离线时，详情页照常显示最后一次已知的信息和对应时间，「重新检查」和「授权访问」不可用，并说明原因。

#### 添加设备与初始化

**添加设备**：

1. 在设备页点「添加设备」，填一个显示名，可以不填，默认用对方的主机名。
2. 页面给出一条安装命令，带 Server 地址和一个配对码。配对码只能用一次，15 分钟内有效，页面显示剩余时间，可以重新生成。
3. 在新 Mac 的终端里粘贴执行。命令会：
   - 从 Server 下载 Dispatcher；
   - 写好配置；
   - 用配对码换取这台设备自己的长期凭据；
   - 配置开机后在后台自动运行；
   - 连上 Server。
4. 连上后，添加对话框显示「已连接」，跳到这台设备的详情页，状态为「待初始化」。

**出错与重跑**：

- 配对码过期或已经用过时，命令失败并说明原因。用户在页面上重新生成配对码即可。
- 安装中途失败可以重跑同一条命令。已经配对过的设备重跑命令不会重复登记，原有身份保留。

**检查清单**：每一项显示通过、缺失、失败或不适用，并给出原因和处理办法（例如一条可复制的 `brew install mise`）。

| 检查项 | 不通过时影响什么 |
|---|---|
| git 可以运行 | 不能作为子设备执行任务 |
| git 提交身份已配置（姓名、邮箱） | 不能作为子设备执行任务 |
| rsync 可以运行 | 不能作为子设备执行任务 |
| mise 或 uv 至少装了一个，两个分别显示 | 两个都没有时，不能作为子设备执行任务 |
| 每个 Agent：已安装、已登录 | 只影响使用这个 Agent 的任务 |
| Claude：代理可连通（不走代理时显示「不走代理」）、保护状态允许运行 | 只影响 Claude 的任务 |
| 每台主设备：已授权、能免交互连通、能读取该主设备上的项目仓库 | 不能执行这台主设备的项目 |
| 本机远程登录已开启（仅当本机是某个项目的主设备，且已有子设备时） | 子设备无法从本机取代码 |

检查的触发和规则：

- 设备每次连上 Server 时自动检查一遍。用户也可以随时点「重新检查」。
- 每项结果都标注检查时间。
- 检查只读取状态，不安装任何东西，也不改动任何配置。
- 必需项全部通过时，设备显示「就绪」。

**移除设备**：

- 移除后，这台设备的凭据作废，它无法再连上 Server。
- 它对主设备的授权一并撤销。主设备当时离线的话，等它上线后再撤销。
- 它的历史会话仍然可以查看。
- 设备上有正在运行的会话时，先提示「移除后这些会话不再上报，设备上的 Agent 不会因此停止」，确认后才移除。
- 某些项目的主设备不能移除，页面说明原因。

**自动升级**：

- 通过安装命令接入的设备，在 Server 升级后如果版本不再兼容，会自动从 Server 下载匹配的版本并重启。
- 设备页显示「升级中」。
- 升级时正在运行的会话会中断，Dispatcher 回来后按现有的恢复机制自动接着做。
- 超过一段时间仍没有以新版本连回，设备页显示「升级未完成」，并提示在该设备上重跑安装命令。
- 主 Mac 上现有的 Dispatcher 继续按原来的方式更新，不需要重新配对。

#### 主设备与子设备互通

**用户负责的前提**：

- 两台机器网络互通，例如在同一局域网，或在同一个 Tailscale 网络。
- 主设备上已打开「远程登录」。

**授权**：

1. 每台设备在安装时生成一把专给 Vibench 用的密钥。
2. 在子设备 B 的详情页对主设备 A 点「授权访问」，A 会把 B 的密钥加入自己的允许列表，并加上访问限制。
3. 加完后，B 立刻测试一次连通，并显示结果。
4. 授权需要 A 和 B 都在线。第一次连接时记录 A 的身份；之后 A 的身份如果变了，连接失败并提示原因。
5. 撤销授权后，B 再也无法访问 A。

**授权后 B 在 A 上能做的事**：

- 读取 A 上所有项目的仓库，也就是 clone 和 fetch。A 后来新增的项目自动包括在内。
- 只读拷贝这些项目目录里的文件。
- 把分支推送到这些仓库，但只能推 `vibench/` 前缀的分支，不能删除分支，不能强推。

**B 不能做的事**：

- 在 A 上执行任何其他命令。
- 读取项目目录以外的文件。
- 改动 A 的工作目录。

#### 在子设备上执行 Issue

**选择设备**：

- 启动 Issue 时，除了选择 Agent，还要选择设备。
- 默认是 Issue 保存的设备，没有保存过就用项目的主设备。规则与 Agent 选择相同：Issue 保存默认值，会话记下当时的选择，重试和恢复沿用原来的设备。
- 每台设备旁显示它对这个项目是否就绪：就绪、不就绪（附原因）或离线。不就绪或离线的设备不能用来启动。
- 选的是主设备时，行为与现在完全相同。

**启动前检查**，在子设备 B 上启动 A 的项目时，任一项不满足就不启动，并显示是哪一项：

- B 在线，并且就绪。
- A 在线。
- B 已获得 A 的授权，并且能连通。
- 所选的 Agent 在 B 上可用。

A 上有未提交的改动时，先提示「主设备上有未提交的改动，这些改动不会带到 B 上」，用户确认后才继续。

**准备目录**：

- 项目在 B 上的目录，相对用户目录的位置与 A 上一致。例如 A 上是 `~/Code/vibench`，B 上也是 `~/Code/vibench`。
- 目录不存在时，启动过程中显示「正在从主设备获取代码」，从 A 取得完整仓库后再启动 Agent。
- 目录已经是这个项目的仓库时，直接使用。
- 目录被别的内容占用时，不启动，并说明目录的位置和原因。
- 获取代码失败时，不启动，显示失败原因，Issue 仍可再次启动。获取中断不会留下不完整的目录。
- B 上同一项目的多个 Issue 共用这个目录，并行时的处理方式与主设备相同，这次不单独处理。

**Agent 会被告知的内容**：Vibench 在 Agent 的系统说明里追加一段子设备说明，不作为用户消息发送。用户在会话里可以展开查看这段说明。内容包括：

- 它在子设备 B 上，主设备是 A，项目在 A 上的路径。
- 开始前先从 A 取得最新代码，从 A 当前所在的分支新建任务分支 `vibench/<Issue 编号>`。这个分支已经存在时，就在上面接着做。
- 需要 `.env` 这类未跟踪的文件时，从 A 的项目目录拷贝，并附上可用的命令。只拷开发需要的文件，按 B 的情况调整其中与本机有关的值，不拷数据库和大目录。
- 按仓库的说明在 B 上搭好环境再开发。环境搭不起来，或缺少只有用户能提供的东西时，停下来问用户。
- 完成后提交，并把任务分支推回 A。
- 不要尝试在 A 上做其他操作。

用户写的内容和 Plan 原文都原样发送。

**交付**：

- Agent 推送后，Issue 上显示「已推送到主设备：`vibench/<Issue 编号>` · 提交 · 时间」，每个回合结束时更新。
- 还没推送时，Issue 上不显示这一项。
- 合并由用户在主设备上自己完成。

#### 跨设备执行 Plan

- 审阅通过、执行 Plan 时，可以选择设备和 Agent，默认是规划会话所在的设备。
- 执行设备与规划设备不同时：
  1. 先完成目标设备的启动前检查和目录准备；
  2. 准备好之后，再结束规划会话，启动执行会话。
- 准备失败时，规划会话保持原状，仍在等待审阅，并显示失败原因。
- 执行会话的第一条消息仍是 `Implement the following plan:` 加 Plan 原文。
  - 跨设备时，不附「规划会话记录在哪里」那一句，因为目标设备读不到规划设备上的文件。
  - 同设备执行时与现在完全相同。
- 目标设备是子设备时，同样追加子设备说明。

#### 最近一次已知额度

- **显示内容**：每台设备的每个 Agent 显示：
  - 账号。
  - 每个限额窗口（例如 5 小时、7 天）的已用或剩余比例。只在数据明确时显示数值。
  - 重置时间。
  - 采集时间。
  - 被限流时显示「已达上限」。
- **数据来源**：从现有会话中被动获取。会话里出现新的额度数据就更新，最晚在回合结束时；没有新数据就保留旧值。不定时刷新，不为了查额度另起会话，不发送查询指令。
- **各种情况的显示**：
  - 没有数据：显示「暂无数据」，不代表额度为零。
  - 设备离线：照常显示旧数据，并标注「设备离线」。
  - 已经过了重置时间：标注「已过重置时间，待下次会话更新」，不显示为满额。
  - 账号变了：旧数据不再显示在新账号下。
- 不同设备的额度不相加。
- 额度不作为启动条件。实际执行时被限流，按现有方式展示。

#### Claude 代理配置

- 每台设备的 Claude 走哪个代理，在这台设备的 Dispatcher 配置里决定：
  - 不配置：使用默认的本机代理，与现在相同。
  - 配置为具体地址：可以是任意端口。
  - 配置为明确的「不走代理」：Claude 直连。
- 配置为空值或非法值时，Dispatcher 报错并拒绝启动，不会因为漏填而变成直连。
- 设备页显示每台设备当前的代理方式，并说明在哪里修改。
- 保护暂停（halt）的规则不变。

#### 断线与失败

- **A 离线**：
  - 不能在子设备上启动 A 的项目，原因写明是主设备离线。
  - 已经在 B 上运行的会话继续运行。推送失败时由 Agent 在会话里说明，A 上线后用户可以让它再推一次。
  - 阅读和编辑草稿不受影响。
- **B 离线**：会话状态按现有的离线方式显示，不会改派到其他设备。
- **授权失效**（A 上的授权被手动删除，或 A 的身份变了）：B 的检查清单显示失败，在 B 上启动 A 的项目会被拦下并说明原因。
- **Server 重启、网络中断**：按现有的事件重发和会话恢复机制处理。
- **升级未完成**：见上文「自动升级」。

### 不做的事

- 通过 GitHub 或其他托管平台创建 PR，以及任何依赖第三方服务的交付方式。
- 自动安装工具和 Agent。检查清单只告诉用户怎么装。
- 由平台执行的依赖安装、项目环境描述和准备流水线。项目环境由 Agent 按说明自己搭。
- 工作目录实时同步。主设备上未提交的改动不会带到子设备。
- 同一项目在一台设备上多个 Issue 并行时的隔离，这由 Issue 的 worktree 支持统一解决。
- 暂停接单、排空后升级。
- 正在运行的会话迁移到另一台设备，以及设备掉线后自动改派。
- 按额度自动选择设备、额度汇总、主动查询额度。
- 在主设备上自动合并任务分支。
- 子设备之间互相取代码。子设备只从项目的主设备取。
- 网络互通的配置（局域网、Tailscale）。这由用户自己完成。

### 验收标准

| 编号 | 检查 |
|---|---|
| A1 | 一台全新的 Mac 执行安装命令后出现在设备页，在线，状态为「待初始化」；重跑安装命令不会多出一台设备 |
| A2 | 配对码过期或已用过时，安装失败并说明原因；页面可以重新生成配对码 |
| A3 | 两台同名设备在列表中可以区分 |
| A4 | 检查清单能分别指出：缺 git、缺 git 提交身份、缺 rsync、mise 和 uv 都没有、Agent 未安装、Agent 未登录、Claude 代理不通、Claude 已暂停、无法连通主设备、无法读取主设备上的仓库；补齐后点「重新检查」，对应项变为通过；检查过程不安装、不修改任何东西 |
| A5 | 设备页每个 Agent 都显示账号；两台设备登录不同账号时，显示的账号不同 |
| A6 | 在 B 上授权访问 A 之后，B 能取得 A 上项目的代码；B 无法在 A 上执行其他命令，无法读取项目目录以外的文件，无法推送 `vibench/` 以外的分支，无法删除分支或强推；撤销授权后，B 不能再访问 A |
| A7 | 启动 Issue 时可以选 B；B 上没有项目目录时自动从 A 取得；会话在 B 上运行，A 的工作目录在执行期间没有任何变化 |
| A8 | B 不就绪、A 离线、B 未获授权、所选 Agent 在 B 上不可用时，都不能启动，并显示具体原因 |
| A9 | B 上的项目目录被其他内容占用时不启动，并说明原因；取代码中断后不留下不完整的目录 |
| A10 | A 上有未提交改动时，启动前出现提示 |
| A11 | B 上的 Agent 知道自己在子设备上，会从 A 取 `.env`，在 `vibench/<Issue 编号>` 分支上工作，并把分支推回 A；用户写的内容和 Plan 原文没有被改动；会话里可以看到追加的子设备说明 |
| A12 | Agent 推送后，Issue 上显示 A 上的分支名和提交 |
| A13 | 在 A 上规划、在 B 上执行时，B 收到的第一条消息是 Plan 原文，不带规划会话记录的路径；B 准备失败时，A 的规划会话仍在等待审阅 |
| A14 | 会话里出现新的额度数据后，额度更新；无数据、设备离线、已过重置时间、账号变化时显示正确；不同设备不汇总；没有额度数据不影响启动 |
| A15 | 配置为「不走代理」的设备上，Claude 直连运行；未配置时走默认代理；空值或非法值时 Dispatcher 报错，不启动 |
| A16 | Server 升级到不兼容的版本后，B 自动升级并重新上线，原来运行中的会话自动恢复 |
| A17 | 移除 B 后，B 不能再连上 Server，B 的历史会话仍可查看；主设备不能被移除 |
| A18 | 只用一台 Mac 时行为不变：旧项目、历史会话照常可用，A 上现有的 Dispatcher 不需要重新配对 |

## Tech Design

### 现状

基线 master `b3379a9`。

**连接与设备**

- `apps/server/src/gateway/gateway.ts`：所有 Dispatcher 共用 `VIBENCH_DISPATCHER_SECRET`。`isAuthorized` 只比较 Bearer 是否等于这个密钥。
- hello 先整体经过 zod 校验（`receive` → `dispatcherMessageSchema`），然后在 `handleHello` 里比较 `protocolVersion`，不一致以 4426 关闭。
  - 因此新版本的 hello 结构一变，旧 Dispatcher 发来的 hello 会先因为不合协议得到 4400，而不是 4426。
- 同一个 id 的新连接以 4409 顶替旧连接。
- `apps/server/src/domain/devices.ts` 的 `recordHello` 按 hello 里的 id upsert 设备行，第一次连接即登记。`pick()` 在没有指定设备、但登记了多台时报 `device_required`。
- Dispatcher 的 id 来自配置，默认 `dsp_<主机名>`（`apps/dispatcher/src/config.ts`）。连接收到 4401、4426 都退出（`src/connection.ts`）。

**项目与启动**

- `projects` 表只有 `deviceId + path`，这就是本 plan 里的「主设备」（`apps/server/src/db/schema.ts`）。
- `AgentDirectory.list(deviceId, refresh, projectId)` 在项目不属于该设备时报「项目不属于这台设备」（`domain/agent-directory.ts`）。能力目录只缓存在内存里。
- `SessionService.startSelectedIssue` 用 `project.deviceId` 检查在线状态，`prepareStart` 把 `deviceId` 和 `cwd` 写成 `project.deviceId` 和 `project.path`（`domain/sessions/service.ts`、`launch.ts`）。
  - 重试时同样覆盖为这两个值。
  - 注释写明 M1 不建 worktree（KI-16.1）。
- `executeSelected` → `carryOut` 的顺序是：`markExecuted` → 停掉规划会话 → `prepareExecution`。
  - 新会话沿用规划会话的 `deviceId` 和 `cwd`。
  - 第一条消息由 `composeExecutionPrompt(plan, planning.transcriptPath)` 拼出；`transcriptPath` 为 null 时只发 plan（`domain/plan-review.ts`）。
- `executeBody` 目前只接受 agent、model、effort（`http/schemas.ts`）。`POST /api/issues/:id/start` 没有请求体。

**Dispatcher**

- 命令有 `agent.inspect`、`project.validate`、`session.*`、`fs.read`、`worktree.*`（`packages/protocol/src/commands.ts`），协议版本是 6（`common.ts`）。
- `git.ts` 的 `git(cwd, args)` 继承 Dispatcher 的环境变量。
- Claude 的 inspect 已经调用了 `query.accountInfo()`，但只把它压成 `authenticated`（`agents/claude/sdk-driver.ts`）。
- Codex 的 `account/read` 也只用来判断是否登录（`agents/codex/handshake.ts`、`contracts.ts`）。
- `apps/dispatcher/AGENTS.md` 写明 inspect「不返回账户身份或凭据」。
- `claude_proxy` 必须是 http 或 https 的 URL，不配置时默认 `http://127.0.0.1:7897`，没有直连选项（`agents/claude/proxy.ts`、`kb/docs/claude-safety.md`）。
- Claude 会话用 `systemPrompt: { type: 'preset', preset: 'claude_code' }`。Codex 的 `thread/start` 和 `thread/resume` 只传 cwd、model、权限和 effort。

**额度数据已经在 Server 里**

- Claude 的 `rate_limit_event` 和 Codex 的 `account/rateLimits/updated` 都作为 `session.message` 原样到达 Server，并存进 `session_events`。只是没有被解释，`session-view.test.ts` 断言它被忽略。
- 实测样本：
  - Claude 的是 `rate_limit_info.unifiedWindows.{five_hour,seven_day}.{utilization: 0.23, resetsAt}`（`apps/dispatcher/tmp/e2e/2026-09-30T05-44-53-510Z/events.jsonl`）。
  - Codex 的是 `params.rateLimits.primary.{usedPercent: 29, windowDurationMins: 10080, resetsAt}`（`tmp/2026-10-11-ki-40-acceptance/stack-executed-api.json`）。

**部署与 Web**

- Dispatcher 用 `bun build --compile --target=bun-darwin-arm64` 编译到 `apps/dispatcher/dist/vibench-dispatcher`。live 使用 `$VIBENCH_LIVE_HOME/bin/vibench-dispatcher`。
- dev 的 Server 只监听 `127.0.0.1:4620`。Server 上除 `/dispatcher/ws` 以外的升级请求一律 404（`src/runtime.ts`），HTTP 鉴权只覆盖 `/api/*`（`http/app.ts`）。
- Web：
  - 设备只在 `pages/ProjectsPage.tsx` 的 `DeviceStrip` 里显示。
  - `features/session/AgentSelector.tsx` 的 `useAgentDirectory(projectId)` 固定查项目所在的设备。
  - 启动入口在 `pages/IssueFormPage.tsx`，执行 Plan 在 `features/session/ExecutePlanDialog.tsx`。

### 方案

整体分工：

- **Server** 负责配对、设备凭据、检查结果的解释、授权编排、启动前的就绪判断、子设备说明的拼接、交付和额度的记录。
- **Dispatcher** 只执行确定的动作，报告原始结果：检查、clone、读主设备仓库状态、维护 SSH 授权和闸门、自升级。
- 子设备访问主设备用 Vibench 自己的一把 SSH 密钥，主设备的 `authorized_keys` 用强制命令把它限制在 git 读写和只读 rsync。
- 平台只负责「目录不存在就 clone」。拉取最新代码、建分支、拷未跟踪文件、搭环境、推送，都由 Agent 按 Server 追加的系统说明完成。

关键决策：

1. **主设备就是 `project.deviceId`**，项目表不加字段。另外加 `project_workspaces`，记录子设备上的路径。
   - 否决：调研阶段的 `primaryDeviceId`，以及把项目身份和路径分开。现有数据不必迁移，也不必改项目接口。
2. **每台设备一个凭据，由配对码换取。**
   - 新设备的 id 由 Server 在配对时生成（`dsp_` 加随机串），与主机名无关。同名设备因此天然可以区分，改主机名也不换身份。
   - 现有设备继续使用共享密钥，不需要重新配对（A18）。
   - 否决：让新设备也用共享密钥。那样无法撤销单台设备，hello 里的 id 也无法和凭据绑定。
3. **受限 SSH 由 Dispatcher 二进制的 `ssh-gate` 子命令实现**，配合 `authorized_keys` 的 `restrict,command="…"`。
   - git 读写交给真实的 `git upload-pack` 和 `git receive-pack`，后者带 `-c receive.denyDeletes=true -c receive.denyNonFastForwards=true -c core.hooksPath=<闸门的 hooks>`，由 pre-receive 拒绝 `refs/heads/vibench/` 以外的引用。
   - rsync 只放行 `--server --sender`（从 A 读），路径必须落在项目目录内。
   - 否决：
     - 完整 SSH：用户已否决。
     - sftp chroot：要改 sshd 配置，需要 root。
     - 经 Server 中转文件：要额外做一个文件传输通道，Agent 也用不了熟悉的 rsync。
4. **Vibench 的 SSH 配置独立放在 `~/.vibench/ssh/`**，包括 `id_ed25519`、`config`、`known_hosts`。
   - 主机别名是 `vibench-<主设备 id>`。用 `HostKeyAlias` 固定主机身份，以授权时 A 报告的主机公钥为准，`StrictHostKeyChecking yes`。
   - clone 时用 `-c core.sshCommand="ssh -F <绝对路径>/config"` 写进仓库配置，Agent 之后直接 `git fetch`、`git push` 即可。
   - A 的地址变了只需重写别名，remote URL 不变。
   - 否决：改用户自己的 `~/.ssh/config` 或 `known_hosts`。
5. **准备目录只有一个命令 `project.prepare`**：目录不存在就 clone 到临时目录，成功后再改名到目标位置；已经是同一个仓库就直接返回；被别的内容占用就报 `path_occupied`。
   - 准备放在创建会话之前，失败时只返回 `startError`，不写会话行。这与现在 `dispatcher_offline` 等启动失败的表现一致。
   - 否决：调研阶段的准备状态机和项目环境描述。
6. **子设备说明作为系统说明追加**：Claude 用 `systemPrompt.append`，Codex 用 thread 的 developer instructions。原文保存在 `sessions.systemAppend`，恢复和重试时原样再传。
   - 否决：拼在用户消息前面，那样违反「用户写的内容原样发送」。
7. **额度完全在 Server 端解释已有事件**：在 `AgentAdapter` 上加 `readQuota`，`ingestEvent` 里落库。Dispatcher 不改。
   - 否决：调研阶段的新上报事件，现在已经没有必要。
8. **自动升级**：Server 收到版本不对的 hello 时，先看原始帧里的 `protocolVersion` 再做结构校验，保证旧版本拿到 4426。通过安装命令接入的设备（`auto_update = true`）收到 4426 后，从 Server 下载匹配版本、校验后替换自己，再退出，由 launchd 重新拉起。
   - 否决：等会话结束再升级。版本不兼容时设备连不上 Server，等下去也没有意义。
9. **安装**：`curl -fsSL <Server>/dispatcher/install.sh | sh -s -- <配对码>`。脚本只负责下载和校验，配对和配置后台运行交给 `vibench-dispatcher pair` 和 `vibench-dispatcher service install` 两个子命令完成（TypeScript，可测试）。curl 下载的文件不带 quarantine 属性，不需要签名和公证。
10. **交付探测**：子设备会话每个回合结束后，Server 让主设备的 Dispatcher 读一下 `vibench/<issueId>` 分支，有变化就记到会话上。
11. **协议升到 v7**：新增命令和 `session.start` 的新字段，A 上的 Server 和现有 Dispatcher 照旧一起升级。

### 数据变动

所有变动都是新增，不改写已有行。迁移按 `apps/server/AGENTS.md`「迁移」的流程：先对拷贝生成，再演练。

**devices 新增列**：

| 列 | 说明 |
|---|---|
| `tokenHash text` | 设备凭据的 SHA-256；null 表示这台设备走共享密钥（现有设备） |
| `removedAt text` | 已移除；移除后 `list` 和 `pick` 都不再返回它 |
| `home text` | hello 报告的 HOME，用来换算子设备上的项目路径 |
| `sshPublicKey text` | hello 报告的 Vibench 公钥 |
| `sshTarget text` | 用户填写的 `user@host[:port]`，子设备通过它连接这台主设备 |
| `claudeProxy text` | hello 报告的 `none` 或不含凭据的 `scheme://host:port` |
| `autoUpdate integer(boolean)` | 默认 false |
| `upgradeFrom text`、`upgradeSince text` | 收到版本不对的 hello 时写入，正常 hello 时清空 |
| `checkReport text(json)` | 最近一次 `device.check` 的原始结果 `{ checkedAt, items }` |

**新表**：

- `device_agents(deviceId, agent, installed, version, authenticated, account json, checkedAt)`，主键 (deviceId, agent)。每次 inspect 成功后写入，设备离线时页面显示它。
- `pairing_codes(id, codeHash unique, name, createdAt, expiresAt, usedAt, deviceId)`。
- `device_access(subDeviceId, masterDeviceId, state, hostKeys json, authorizedAt)`，主键 (sub, master)。
  - `state` 取 `authorized` 或 `revoking`。后者表示主设备离线，撤销还没执行。
- `project_workspaces(projectId, deviceId, path, preparedAt)`，主键 (projectId, deviceId)。只记子设备。
- `agent_quota(deviceId, agent, account, window, status, usedPercent, resetsAt, observedAt, sessionId, seq)`，主键 (deviceId, agent, account, window)。
  - `account` 是观测时这台设备这个 Agent 的账号标签，未知时为 `''`。
  - `window` 的取值：Claude 是 `unifiedWindows` 的键或 `rateLimitType`；Codex 是 `<limitId>:<windowDurationMins>`。

**issues 新增**：`deviceId text null`，引用 devices，表示默认执行设备；null 表示项目的主设备。

**sessions 新增**：

- `systemAppend text null`：子设备说明，与发出去的完全一致。
- `deliveryBranch`、`deliveryCommit`、`deliveryCommittedAt text null`。

**旧数据**：

- 现有设备、项目、会话不动。
- 额度第一版不从历史 `session_events` 回填：账号未知，旧数据也可能误导。

**配置**：

- Server 新增：
  - `VIBENCH_PUBLIC_URL`：设备访问 Server 用的地址，安装命令会用到；不配置时「添加设备」直接报错。
  - `VIBENCH_DISPATCHER_BINARY`：提供下载的二进制。dev 是 `apps/dispatcher/dist/vibench-dispatcher`，live 是 `$VIBENCH_LIVE_HOME/bin/vibench-dispatcher`。
- Dispatcher 新增：
  - `auto_update`。
  - `claude_proxy` 接受 `"none"`。

### 逻辑变动

**`packages/protocol`（v7，单独提交）**

- 新命令：

  | 命令 | 发给谁 | 作用 | 结果 |
  |---|---|---|---|
  | `device.check { masters: [{ deviceId, repos: string[] }] }` | 子设备 | 逐项检查 | `{ items: [{ id, status: 'pass'\|'missing'\|'fail'\|'na', detail? }] }` |
  | `project.status { path, branch? }` | 主设备 | 读仓库状态 | `{ currentBranch, head, dirty, branchHead: { commit, committedAt } \| null }` |
  | `project.prepare { path, masterDeviceId, sourcePath }` | 子设备 | 目录不存在就 clone | `{ path, cloned }` |
  | `access.configure { masters: [{ deviceId, sshTarget, hostKeys }] }` | 子设备 | 写 Vibench 自己的 ssh 配置 | — |
  | `access.authorize { deviceId, publicKey, roots }` | 主设备 | 加入授权 | `{ hostKeys }` |
  | `access.revoke { deviceId }` | 主设备 | 撤销授权 | — |
  | `access.sync { roots }` | 主设备 | 更新闸门允许的项目目录 | — |

- 检查项 id：`git`、`git_identity`、`rsync`、`mise`、`uv`、`claude_proxy`、`remote_login`、`master:<id>:ssh`、`master:<id>:repo:<path>`。
- 字段变化：
  - `session.start` 加 `systemAppend?: string`。
  - `hello.dispatcher` 加 `home?`、`sshPublicKey?`、`claudeProxy?`、`autoUpdate?`。
  - `agentInspectionSchema` 加 `account?: { label, plan? } | null`。
- `ERROR_CODES` 补 `path_occupied`、`access_denied`。
- 按「先示例消息和测试 → zod → `pnpm gen:schema`」的顺序改，`PROTOCOL_VERSION = 7`。

**`packages/http`（单独提交）**

- `Device` 加 `removed`、`sshTarget`、`claudeProxy`、`upgrade`、`readiness`（待初始化 / 就绪 / 阻塞项数量）、`masterOf: string[]`、`runningSessions`。
- 新的 `DeviceDetail`：`agents`（含账号和额度）、`checks`（Server 解释后的条目：标题、状态、原因、修复命令、检查时间）、`access`（作为主设备的授权列表、作为子设备的访问状态）。
- 新的 `ProjectDeviceReadiness`：设备 id、是不是主设备、在线状态、`ready`、问题列表。
- `Issue` 加 `deviceId`、`delivery`。`Session` 加 `deviceId`（如果还没有）、`systemAppend`、`delivery`。
- 新的推送 `device.updated` 沿用现有结构，额度和检查变化时也发它，Web 收到后重新取详情。

**Server**

- `gateway/gateway.ts`
  - 鉴权改成 `authenticate(header) → { kind: 'shared' } | { kind: 'device', deviceId } | null`，设备凭据通过 hook 查 `devices.tokenHash`，已移除的视为无效。
  - `receive` 里先看原始帧：`kind === 'hello'` 且 `protocolVersion !== PROTOCOL_VERSION` 时，调用 `onVersionMismatch(id, version)`，再以 4426 关闭。
  - `handleHello`：凭据属于设备时，`hello.dispatcher.id` 必须相同；id 属于已移除的设备时，以 4401 关闭。
  - `sendCommand` 增加单次 `timeoutMs`：`project.prepare` 10 分钟，`device.check` 和 `access.authorize` 60 秒。
  - 新增 `disconnect(deviceId, code)`，移除设备时使用。
- `domain/devices.ts`
  - `recordHello` 写入新字段，并清空升级标记。
  - `list` 和 `pick` 排除已移除的设备；`pick` 的「多台」判断只看未移除的设备。
  - 新增：`setSshTarget`（校验 `user@host[:port]`）、`remove`、`recordVersionMismatch`。
    - `remove`：设备是项目的主设备时返回 409 `device_is_master`。否则依次撤销授权、清空 `tokenHash`、写 `removedAt`、断开连接。不停止会话。
  - 视图里算出 `upgrade`：`upgradeSince` 超过 10 分钟还没有正常 hello 时，显示「升级未完成」。
- 新增 `domain/pairing.ts`
  - `createCode(name)`：生成 8 位 base32 码，显示成 `ABCD-EFGH`，只存哈希，15 分钟过期。返回码、过期时间，以及用 `VIBENCH_PUBLIC_URL` 拼出的安装命令。
  - `redeem({ code, name, version, os, arch })`：码有效时建设备行，id 为 `newId('dsp')`，生成 32 字节凭据，存哈希，标记码已使用，返回 `{ deviceId, token, serverUrl }`。
  - 失败按来源 IP 计数，沿用登录锁定的参数。
- 新增 `domain/device-access.ts`
  - `authorize(sub, master)`：
    1. 要求两台都在线，主设备填了 `sshTarget`，子设备已报告公钥。
    2. 对主设备发 `access.authorize`，`roots` 是它所有项目的路径。
    3. 写 `device_access`。
    4. 对子设备发 `access.configure`，内容是它所有已授权的主设备。
    5. 立即检查一次子设备。
  - `revoke`：主设备在线就立即撤销，否则记为 `revoking`，等它下次 hello 时补做。
  - `syncRoots(master)`：在主设备 hello 和该设备新增项目时调用。
  - `configure(sub)`：在子设备 hello 和主设备 `sshTarget` 变化时调用。
- 新增 `domain/device-checks.ts`
  - `run(deviceId)`：组装 masters 和各自的 repos，发 `device.check`，结果写入 `checkReport`，推送 `device.updated`。设备 hello 之后自动运行一次，不阻塞 welcome；「重新检查」也调用它。
  - `present(...)`：把原始结果、`device_agents`、Claude 保护状态合成用户看到的清单。
    - 修复命令写在 Server 的一张对照表里，例如 `xcode-select --install`、`git config --global user.name …`、`brew install mise`、`curl -LsSf https://astral.sh/uv/install.sh | sh`、Claude 和 Codex 的安装与登录命令、打开远程登录的系统设置路径。
    - `remote_login` 只在本机是某个项目的主设备、并且存在其他未移除设备时才显示，其余情况为 na。
  - `readiness(deviceId, projectId)`：主设备上只看 Agent。子设备上要求：
    - 设备在线；
    - `git`、`git_identity`、`rsync` 通过；
    - `mise`、`uv` 至少一个通过；
    - 主设备在线；
    - `device_access` 为 authorized；
    - 该主设备的 ssh 和该仓库的 repo 两项通过。
- `domain/agent-directory.ts`
  - 去掉「项目不属于这台设备」，改成 `projects.assertRunnableOn(projectId, deviceId)`：设备是主设备，或者有该主设备的 authorized 访问记录。
  - 查询成功后写 `device_agents`，账号来自 `inspection.account`。设备离线时返回持久化的那份，并标记为 stale。
- `domain/projects.ts`
  - `add` 之后，如果这台设备有已授权的子设备，就对它调用 `syncRoots`。
  - 新增 `workspacePath(project, device)`：项目路径在主设备 HOME 下时，换成子设备 HOME 加相同的相对路径；否则用同一个绝对路径。
- 新增 `domain/sub-device.ts`
  - `preflight(project, deviceId, acknowledgeDirty)`：
    1. 检查 `readiness`。
    2. 对主设备发 `project.status`，`dirty > 0` 并且没有确认时，返回 `startError { code: 'master_dirty' }`。
    3. 对子设备发 `project.prepare`，写 `project_workspaces`。
    4. 返回 `{ deviceId, cwd, systemAppend }`。
  - `composeSubDeviceAppend(...)` 拼出系统说明，模板固定在代码里，测试逐字断言。包含：
    - 子设备和主设备的名字；
    - 项目在 A 上的路径，以及本地 checkout 的路径；
    - 分支名 `vibench/<issueId>`；
    - A 当前的分支和 HEAD 的短 SHA；
    - 拷贝未跟踪文件的 rsync 示例，带 `-e "ssh -F <路径>"`，以及「只拷开发需要的、调整本机相关的值、不拷数据库」；
    - 按仓库说明搭环境，缺用户才能提供的东西时提问；
    - 完成后 `git push origin vibench/<issueId>`，说明不能强推、不能删分支；
    - 不要在 A 上做别的事。

    用英文写，与 Claude Code 自身的系统提示一致。
- `domain/sessions/service.ts`、`launch.ts`
  - `startSelectedIssue(issueId, { acknowledgeDirty })`：
    - 目标设备是 `existing?.deviceId ?? issue.deviceId ?? project.deviceId`。
    - 目标不是主设备时，先调用 `subDevice.preflight`，失败返回 `startError`，不写任何行。
    - `assertClaudeAllowed` 和 `resolveSelection` 都针对目标设备。
  - `prepareStart` 增加 `placement { deviceId, cwd, systemAppend }` 参数。重试时沿用已有会话的值，不再覆盖成项目路径。
  - `prepareResume` 把 `systemAppend` 放进 payload。
  - `executeSelected` 和 `carryOut` 接受 `deviceId` 与 `acknowledgeDirty`：
    - 目标设备默认是规划设备。
    - 目标是子设备时，在 `markExecuted` 和停止规划会话**之前**完成 preflight 和 prepare。失败时直接抛错，规划会话不受影响。
    - `prepareExecution` 用 placement，`transcriptPath` 只在同设备时才传。
  - `handleEvent`：`result.idleSince` 出现、并且会话不在项目的主设备上时，异步 `probeDelivery`。它向主设备发 `project.status { path: project.path, branch }`，`branchHead` 有变化就写会话的 delivery 字段，并推送会话和 Issue 的更新。主设备离线时跳过。
- `domain/sessions/ingest.ts` 与 `agents/`
  - `AgentAdapter` 加 `readQuota?(event): QuotaObservation[]`，实现在 `agents/claude/quota.ts` 和 `agents/codex/quota.ts`。
    - Claude：优先用 `unifiedWindows`，utilization 乘 100（单位见「风险」）；`status` 和 `rateLimitType` 记到对应窗口。
    - Codex：取 primary 和 secondary 的 `usedPercent`、`windowDurationMins`、`resetsAt`。
  - `ingestEvent` 在存下事件的同一个事务里，按 `observedAt`（事件的 ts）和 seq 只保留更新的一条。有变化时推送 `device.updated`。
  - 显示状态在视图层判断：已过重置时间、设备离线、账号与当前账号不一致（不一致时不显示）。
- `http/app.ts`、`schemas.ts`
  - `GET /api/devices/:id`
  - `PATCH /api/devices/:id { sshTarget }`
  - `POST /api/devices/:id/check`
  - `DELETE /api/devices/:id`
  - `POST /api/devices/pairings`
  - `PUT /api/devices/:subId/access/:masterId`、`DELETE /api/devices/:subId/access/:masterId`
  - `GET /api/projects/:id/devices`
  - Issue 的新建和 PATCH 接受 `deviceId`。
  - `POST /api/issues/:id/start` 接受可选的 `{ acknowledgeDirty }`。
  - `executeBody` 加 `deviceId` 和 `acknowledgeDirty`。
  - 不经过 `/api` 鉴权的 `/dispatcher/*`：
    - `GET /dispatcher/install.sh`
    - `GET /dispatcher/download/darwin-arm64`：响应头带 `X-Vibench-Version`、`X-Vibench-Protocol`、`X-Vibench-Sha256`；文件不存在时返回 404 和说明。
    - `POST /dispatcher/pair`
- `config.ts`：`VIBENCH_PUBLIC_URL`、`VIBENCH_DISPATCHER_BINARY`。

**Dispatcher**

- `config.ts`
  - `auto_update`（布尔，默认 false）。
  - `claude_proxy` 接受 `"none"`：不配置仍是默认代理，空值和非法值仍然报错。
  - 新增 `sshDir`，固定为 `~/.vibench/ssh`。
- `main.ts` 增加子命令：
  - `pair --server <url> --code <code> [--name]`：调用 `/dispatcher/pair`，以 600 权限写 `~/.config/vibench/dispatcher.toml`（`server_url`、`token`、`dispatcher_id`、`dispatcher_name`、`auto_update = true`）。已经有同一个 Server 的凭据时直接成功。
  - `service install`：写 `~/Library/LaunchAgents/com.vibench.dispatcher.plist`，设置 `RunAtLoad`、`KeepAlive`，PATH 用安装时的 PATH，日志写到 `~/.vibench/logs/`；然后 `launchctl bootstrap`，已加载时改用 `kickstart -k`。
  - `ssh-gate [--device <id>]` 与 `ssh-gate pre-receive`：见下面的 `ssh-gate.ts`。
- 启动时：
  - `~/.vibench/ssh/id_ed25519` 不存在时用 `ssh-keygen -t ed25519 -N ''` 生成。
  - hello 带上 `home`、`sshPublicKey`、`claudeProxy`（脱敏后）和 `autoUpdate`。
- `connection.ts`：收到 4426 并且 `autoUpdate` 时调用 `self-update.ts`：
  1. 从 `server_url` 换算出下载地址；
  2. 核对响应头里的协议版本，等于 4426 原因里的版本才继续；
  3. 下载到 `execPath` 同一目录的临时文件，校验 sha256，`chmod`，`rename`；
  4. 以非 0 退出，由 launchd 重启。

  校验不通过时，写一个退避文件，10 分钟内不再尝试。
- `commands/checks.ts`（`device.check`）：
  - 工具类检查执行 `git --version`、`git config --global user.name/user.email`、`rsync --version`、`mise --version`、`uv --version`，看退出码和输出。
  - `claude_proxy`：对代理的 host:port 做 3 秒 TCP 连接；配置为 none 时为 na。
  - `remote_login`：本机 22 端口的 TCP 连接。
  - 每个 master：`ssh -F <config> vibench-<id> vibench-gate ping`；每个 repo：`git ls-remote vibench-<id>:<path> HEAD`。
  - 只报告事实，不安装任何东西。
- `commands/project.ts`
  - `project.status`：用 `git rev-parse`、`git status --porcelain`，以及 `git log -1 --format=%H%x00%cI refs/heads/<branch>`。
  - `project.prepare`：
    - 目标是 git 仓库、并且 `remote.origin.url` 等于 `vibench-<master>:<sourcePath>` 时，返回 `cloned: false`。
    - 目标存在但不满足上面的条件时，报 `path_occupied`。
    - 目标不存在时，clone 到同一父目录下的 `.vibench-clone-<随机>`，带 `-c core.sshCommand=...`，成功后 `rename`，失败时删除临时目录。
- `commands/access.ts`
  - `access.configure`：重写 `config` 和 `known_hosts`，每台 master 一个 `Host` 块，写法见「方案」第 4 条。
  - `access.authorize`：
    1. 确保 `~/.vibench/bin/vibench-dispatcher` 存在：自己是编译后的二进制时复制自己，否则从 Server 下载。
    2. 写 `~/.vibench/ssh-gate/allow.json`（roots）和 `hooks/pre-receive`。
    3. 在 `~/.ssh/authorized_keys` 里替换或追加一行 `restrict,command="<绝对路径> ssh-gate --device <id>" <公钥> vibench:<id>`。不存在时以 700 和 600 的权限创建。
    4. 读取 `/etc/ssh/ssh_host_*_key.pub`，作为 `hostKeys` 返回。
  - `access.revoke`：删掉带 `vibench:<id>` 标记的那一行。
  - `access.sync`：重写 `allow.json`。
- `ssh-gate.ts`
  - 用严格的 shell 分词（只认普通词和单引号）解析 `SSH_ORIGINAL_COMMAND`。
  - 放行以下几种，其余一律拒绝，并写入 `~/.vibench/ssh-gate/gate.log`：
    - `vibench-gate ping`：输出 ok。
    - `git-upload-pack '<path>'`：realpath 后必须等于某个 root，然后执行 `git upload-pack`。
    - `git-receive-pack '<path>'`：同样检查，然后执行带三个 `-c` 的 `git receive-pack`。
    - `rsync --server --sender …`：
      - 长选项按白名单检查；
      - 短选项串中 `e.` 之前不能出现 `L`、`k`，避免跟随软链读到目录外；
      - `.` 之后的每个路径，realpath 后必须落在某个 root 内；
      - 然后执行 `rsync`，参数保持原样。
  - `pre-receive` 模式：逐行读标准输入，ref 不是 `refs/heads/vibench/` 开头、或者新值全为 0 时，退出码为 1。
- `agents/claude/sdk-driver.ts`
  - inspect 返回 `account: { label: email ?? organization, plan: subscriptionType }`。
  - 会话：`systemAppend` 存在时传 `systemPrompt: { type: 'preset', preset: 'claude_code', append }`。
  - `proxy.ts` 的 `none`：`claudeEnvironment` 把 `HTTP_PROXY`、`HTTPS_PROXY` 及小写变体全部设为空串，防止继承来的代理生效。
- `agents/codex/`
  - inspect 从 `account/read` 读账号（`account.email`、`account.planType`）。
  - `openThread` 在 `systemAppend` 存在时传 developer instructions，字段名以本机 Codex 的协议结构为准（见「风险」）。
  - `contracts.ts` 只为实际读取的字段加检查。

**Web**

- 新页面：
  - `pages/DevicesPage.tsx`（`/devices`）：列表，以及「添加设备」对话框（显示名、安装命令、剩余时间、重新生成、连上后跳转详情）。
  - `pages/DevicePage.tsx`（`/devices/:deviceId`）：基本信息、Agent 及账号和额度、检查清单（每项可复制修复命令，带「重新检查」）、作为主设备的 SSH 地址编辑和授权列表、作为子设备的授权按钮、移除对话框。
- 导航加「设备」。`ProjectsPage` 的 `DeviceStrip` 保留，加一个跳转设备页的链接。
- 新的 `features/session/DeviceSelector.tsx`，用在 `IssueFormPage` 和 `ExecutePlanDialog`：
  - 数据来自 `/api/projects/:id/devices`，不就绪的设备显示原因、不可选。
  - `useAgentDirectory(projectId, deviceId)` 改为按所选设备查。
- `startError.code === 'master_dirty'` 时弹出确认框，确认后带上 `acknowledgeDirty` 重新提交。
- 启动请求进行中，并且目标是子设备时，按钮和状态文字显示「正在从主设备获取代码」。
- Issue 页和 Workbench 的 `IssueMeta` 显示 delivery。会话配置区可以展开「子设备说明」。
- 每种新状态在 Storybook 里各有一个故事和断言，`storybook/fake-server` 补上对应的接口。

**文档**

- `kb/docs/dispatcher-protocol.md`：v7、凭据、自动升级、新命令。
- `kb/docs/server-api.md`：新接口、启动和执行的新参数、delivery、额度。
- `kb/docs/claude-safety.md`：`none`。
- `kb/docs/deployment.md`：两个新配置、`/dispatcher/*` 的入口。
- 新的 `kb/docs/multi-device.md`：给用户看的接入步骤、网络前提、闸门能做什么、出问题时看哪里。在 AGENTS.md 的 Documentation 里加索引。
- 根 AGENTS.md：
  - 「用户写的内容原样发送」补两点：子设备说明以系统说明的形式追加；跨设备执行 Plan 时不带会话记录那句。
  - Dispatcher 那一行补上 `ssh-gate`。
- `apps/dispatcher/AGENTS.md`：inspect 改为返回账号标签，仍然不返回凭据。

### 实施步骤

- [x] 1. 协议 v7：示例消息和测试 → zod → `pnpm gen:schema`，单独提交。
- [x] 2. `packages/http` 的新类型，单独提交。
- [x] 3. Server 迁移（新增的列和表），对 `dev.sqlite` 的拷贝演练。
- [x] 4. Server：设备凭据鉴权、hello 版本预检、配对、移除、`/dispatcher/pair`；Dispatcher：`pair` 子命令、hello 新字段、SSH 密钥。用两个 FakeDispatcher 验证凭据与 id 的绑定、移除后被拒、同名设备并存。
- [x] 5. Dispatcher：`claude_proxy = "none"`、inspect 返回账号；Server：`device_agents` 持久化，`AgentDirectory` 放宽项目校验。
- [x] 6. 检查清单：Dispatcher 的 `device.check`；Server 的 `device-checks.ts`、就绪判断和修复命令对照表。
- [x] 7. 访问授权：Dispatcher 的 `ssh-gate`、`access.*`；Server 的 `device-access.ts` 和接口。用本机 Remote Login 加临时 HOME 跑一次真实 ssh 的闸门测试。
- [x] 8. 子设备启动：`project.status`、`project.prepare`、`sub-device.ts`、`placement`、`systemAppend` 一路传到 Claude 和 Codex。
- [x] 9. 跨设备执行 Plan。
- [x] 10. 交付探测。
- [x] 11. 额度：两个 adapter 的 `readQuota`、`agent_quota`、视图。
- [x] 12. 安装与升级：`install.sh`、下载接口、`service install`、`self-update`。
- [x] 13. Web：设备页、添加设备、选择器、确认框、delivery、子设备说明、额度，以及对应的故事。
- [x] 14. 文档与 AGENTS.md。
- [x] 15. 两台物理 Mac 按「测试与验证」验收。A1–A18 的结果见 V3 总结（私有归档 2026-10-21-multi-device-v3.md）；A14 和 `/usage` 的对照还要用户来做，见 `kb/next-up.md`。

### 测试与验证

| 验收 | 自动化测试 | 实机 |
|---|---|---|
| A1、A2 | Server：配对码的生成、过期、重复使用、错误计数；`pair` 子命令幂等（Dispatcher 的 bun test 加假 Server） | B 上运行安装命令，看到设备上线，再跑一次 |
| A3 | Server：两台同名、不同 id 的设备并存，凭据和 id 不一致时以 4401 关闭 | 设备页截图 |
| A4 | Dispatcher：`device.check` 在临时 HOME 和假 PATH 下逐项得到 missing 或 fail；Server：清单的呈现和就绪判断 | B 上逐项拿掉工具后重新检查 |
| A5 | Dispatcher：inspect 返回账号；Server：`device_agents` 的持久化和视图 | 两台不同账号 |
| A6 | Dispatcher：`ssh-gate` 的命令判定表测试（允许和拒绝的样例都有，包括目录外路径、软链、强推、删除、非 vibench 分支、任意命令）、pre-receive 测试、authorized_keys 增删 | 真实 ssh：B 执行 `ssh vibench-A ls`，以及 push main、`git push -f`、rsync 读 `~/.ssh` 都被拒；撤销后 clone 失败 |
| A7、A9 | Dispatcher：`project.prepare` 的 clone、复用、占用、中断后不留临时目录；Server：placement 和 cwd 的换算 | B 上从零 clone 并运行；A 的 `git status` 前后一致 |
| A8、A10 | Server：preflight 的每一种拒绝；`master_dirty` 和确认后的重新提交 | — |
| A11 | Server：`composeSubDeviceAppend` 逐字断言，会话保存并在恢复时重传；Dispatcher：Claude 的 append 传进 SDK，Codex 的 developer instructions 传进 thread | 真实会话里 Agent 按说明拷 `.env`、推分支 |
| A12 | Server：probeDelivery 写字段和推送 | Issue 页显示分支和提交 |
| A13 | Server：跨设备执行时 prepare 失败不调用 `markExecuted` 和 stop，第一条消息不带会话记录那句 | A 规划、B 执行 |
| A14 | Server：两个 adapter 的 `readQuota` 用上面两个真实样本做示例；比较新旧、账号切换、过期的视图 | 两台各跑一个回合 |
| A15 | Dispatcher：`none` 时环境里没有代理，空值报错 | B 配成 none 后跑 Claude |
| A16 | Server：旧结构的 hello 得到 4426；Dispatcher：self-update 的校验、退避、替换（假 Server 提供二进制） | 改协议版本后看 B 自动回来，会话恢复 |
| A17 | Server：移除流程、主设备拒绝移除、移除后的 hello 得到 4401 | — |
| A18 | Server：共享密钥的现有设备照常连接；现有会话测试全部通过 | dev 组照常使用 |

- Web 的每种状态在故事里断言，跑 `apps/web` 的 `pnpm test`。
- 实机验收需要 B 能访问 dev 的 Server：在 A 上用 `tailscale serve` 把 `127.0.0.1:4620` 暴露在 tailnet，`VIBENCH_PUBLIC_URL` 指向它。验收结束后关掉。
- 改了会话逻辑、Dispatcher 和协议，合并前按 `kb/docs/acceptance.md` 做一次真实走查。

### 风险与待定

- **Codex 的 developer instructions**：已实测（[风险实测](../notes/2026-10-21-multi-device-spike.md)，Codex 0.163.0）。
  - 字段是 `developerInstructions`。`thread/start` 时传入的说明有效，跨进程恢复后仍在 thread 里。
  - `thread/resume` 时传的新说明不生效，所以 Codex 只在 start 时传。A11 不受影响。
  - 上下文压缩后说明是否还在，没有验证。
- **Codex `account/read` 的账号字段名**：要实测。拿不到时显示「账号未知」。
- **Claude 的 `utilization` 单位**：样本是 0.23，按比例理解；但 SDK 的类型没有说明，要和同一时刻的 `/usage` 对照一次。
- **rsync 闸门的参数解析**：两种客户端的样本已抓到（[风险实测](../notes/2026-10-21-multi-device-spike.md)）。
  - 两者的短选项写法不同，路径带空格时的转义也不同，分词要支持反斜杠转义。解析规则见[协调记录](2026-10-21-multi-device-coordination.md)的「决定」。
  - 服务端固定用 `/usr/bin/rsync`，四种客户端和服务端的组合都实测互通。
  - 样本覆盖不到的组合一律拒绝。
- **macOS sshd 的强制命令**：通过登录 shell 执行，PATH 很短，所以闸门里一律使用绝对路径。
  - `restrict` 选项需要 OpenSSH 7.2 以上，macOS 自带的版本满足。
  - 项目放在 `~/Documents` 这类受 TCC 保护的目录时，远程登录需要打开「允许远程用户完全磁盘访问」。
- **`git -c core.hooksPath` 会跳过 A 仓库自己的 hooks**：只影响 B 的推送，这是有意的，要写进 `multi-device.md`。
- **clone 时请求会挂很久**：大仓库首次 clone 时启动请求可能持续几分钟。手机切到后台导致请求中断时，Server 照常做完；但如果是失败，用户看不到 `startError`，再次启动时才会看到。
- **launchd 的 PATH 是安装那一刻的快照**：之后才装的工具可能找不到。检查清单的结果反映的正是 launchd 环境，提示里要写清楚「装完后重跑安装命令或重启服务」。
- **自升级依赖 Server 上的二进制与代码同步**：dev 里没有先 `pnpm build` 时，下载接口返回 404，B 会一直离线并显示「升级未完成」。
- **live 的入口不在本期**：Caddy 加 `/dispatcher/*`、把 live 暴露到 tailnet，按「只在 dev 开发」的约定不在本期做，验收只用 dev。
- **同一项目在 B 上并行**：多个 Issue 共用一个目录，与 KI-16.1 是同一个问题，不在本期解决。
