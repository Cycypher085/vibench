---
created: 2026-12-22
tags:
  - coordinator
  - models
  - agents
  - dispatcher
---

# 别名自动跟随新模型，加一个模型页面：看得到每个 Agent 的模型，能刷新，也能更新 Agent

> 状态：第二稿（2026-12-22）。用户在 Q8 里取消了「点了刷新别名才跟随」：Server 一知道新的模型目录，开着的 Coordinator 的别名就跟过去。界面规则由 design 写在「功能与交互」末尾的「界面」一段，稿子在 `mockups/`。

## PRD

### 背景

2026-12-22 Opus 5.6 和 Sonnet 5.6 发布，Vibench 里看不到。查下来新模型要过三段才到 Worker：

| 段 | 现在 | 问题 |
|---|---|---|
| 设备上的 Agent 命令行 | 模型目录是各家命令行自己报的。Claude 的清单随 Claude Code 版本走：本机是 2.1.347，5.6 在 2.1.354 才加进去 | 命令行不更新就永远没有新模型。本机关了 Claude Code 的自动更新，只通过 Vibench 用它的人也不会想到去终端里更新 |
| Server 的模型目录 | 不是启动时读一次，而是有人用到才向设备重查（选择器、Issue 开工、新建 Coordinator、重新读取配置） | 没有一个地方能看到「现在认得哪些模型」，也没有明确的「刷新」 |
| 别名变成具体模型 | `coordinator.yaml` 里写的是不带版本号的别名（`opus`、`sonnet/high`）。新建 Coordinator 和「重新读取」时解析一次，结果存在这个 Coordinator 里 | 已经开着的 Coordinator 一直用解析那一刻的版本，出了 5.6 还在用 5.5 |

用户的要求：配置里不带版本号的别名，最终都要指向新模型；要有一个页面看清楚支持哪些 Agent、探测到哪些、各有哪些模型，并在这里手动刷新；页面上还要显示各 Agent 命令行的版本，有新版本时能点一下更新。

用词：用户说的「provider」「agent harness」在 Vibench 里叫 **Agent**（Claude Code、Codex、Antigravity）。Vibench 里的「Provider」已经指 Claude 的订阅和 API Key 两种用法，页面文字不要混用。

### 目标

Vibench 一知道某个 Agent 有了新模型，所有开着的 Coordinator 再按别名开 Worker、换会话，用的一定是最新的模型，不需要用户为此再做任何操作，也不重启 Server 和 Dispatcher。模型页面让用户看清现在认得哪些模型，并在这里更新 Agent、让 Vibench 重新检查。

### 功能与交互

分两期。第 1–9 条是行为，界面的样子和文字在本节末尾的「界面」一段。

**第一期：模型页面和别名跟随**

1. **模型页面**。按设备列出每个 Agent：
   - 装没装、版本、登没登录和账号、能不能运行 Coordinator、上次检查的时间；检查失败时写原因，结果是旧的要标出来。
   - 这个 Agent 的全部模型，每个模型的名字和支持的 effort。Claude 同时有订阅和 API Key 时，两份目录分开列。
   - 设备离线时照样显示上一次的结果并标明，刷新不能按。
2. **刷新一个 Agent 的模型目录**。每个 Agent 有自己的「刷新」。点了之后向设备重新检查这一个 Agent，页面换成新结果。刷新失败时保留旧结果并写出原因。刷新只是让 Vibench 重新检查的手段，别名跟不跟随不取决于它（见下一条）。
3. **模型目录一变，别名就跟随**。Vibench 每拿到一份和上次不同的模型目录，不管是因为页面上的刷新、打开某个页面时顺带的检查、Issue 开工，还是新建 Coordinator，都当场让这台设备上所有开着的 Coordinator（不管有没有在工作）按新目录重新解析配置里的模型：
   - 不带版本号的别名指向目录里版本最高的那个。`opus` 原来是 5.5，目录里有了 5.6 就变成 5.6。
   - 写了完整名字的（`claude-opus-5-5`，包括用户在换会话时选的具体模型）不变。
   - 已经在跑的 Worker 会话和 Router 当前的会话不变。之后新开的 Worker、Router 下一次换会话才用新的。
   - 新版本不支持原来写的 effort（写了 `opus/xhigh`，新的 Opus 没有 xhigh）时，这一项作废，顺延到列表里的下一项；不降档，也不退回旧版本。
   - 这次没查到目录的 Agent（没登录、检查失败），它名下的模型保持原样。
   - 结束后又重新打开的 Coordinator，在重新打开时按当时的目录跟随一次。
4. **指向变了要说出来**。别名的指向变了的 Coordinator，Thread 里记一行，Router 也收到同样的信息。说法是「opus 的指向从 claude-opus-5-5 更新到了 claude-opus-5-6」，每个别名一行。有顺延的再加一行，说清哪一项用不了、为什么、现在用的是哪个。指向没变的 Coordinator 不记。
5. **页面上的反馈**。刷新完成后页面说明模型目录新增了哪些模型，或者没有变化。页面不统计哪些 Coordinator 的别名变了：那是自动发生的，记在各自的 Thread 里。

**第二期：版本和更新**

6. **显示版本并检查新版本**。打开页面时，对在线设备上装了的每个 Agent 查一次有没有新版本，写出「当前版本」和「最新版本」。查不到最新版本时照实写查不到，不当成没有更新。
7. **点击更新**。有新版本时出现「更新」。点了先确认：写明要更新到哪个版本、这台设备上这个 Agent 现在有几条会话的进程在运行。确认后在设备上运行这个 Agent 自己的更新命令，页面显示正在更新；离开页面再回来仍然看得到正在更新。
8. **更新之后**。成功后自动做一次第 2 步的刷新，目录变了别名就按第 3 条跟随，页面写出新版本。失败时写出更新命令的输出末尾，版本和目录保持原样，可以再试。
9. **不能更新的情况**。设备离线、Agent 没安装、Claude 处于保护暂停时，不检查也不能更新，写明原因。

**界面**（稿子：`mockups/model-page.html`。第一版用户 2026-12-22 批准，按 Q8 改成第二版。各状态的样子看稿子，文字以这里为准）

- **入口**：Deck 和手机 Coordinator 列表共用的右上角菜单，在「设备」下面加「模型」（图标 `Cpu`），地址 `/models`，在 `CoordinatorLayout` 下。版式照存储页：顶栏「首页 › 模型」加菜单；设备页签写设备名和在线的点，离线的加「离线」，打开时停在跑 Server 的那台；内容最宽 1060px。手机上是同一页。
- **页面开头一句**：「Vibench 知道的每台设备上各 Agent 的版本、登录和模型目录。配置里不带版本号的别名（如 opus）每次开会话时都指向这里最新的模型，开着的 Coordinator 也一样。设备上的命令行更新以后，点「刷新模型目录」重新检查这个 Agent。」
- **每个 Agent 一块**，顺序 Claude Code、Codex、Antigravity，没安装的也列出：
  - 第一行：名字、状态（已登录 / 没登录 / 没安装 / 检查失败 / 已暂停）。右边是「上次检查：3 分钟前」和「刷新模型目录」。手机上按钮只写「刷新」，检查时间换到下一行。
  - 一行事实：版本、账号、Coordinator（能运行 / 不能运行）。没登录时账号写「没有登录」。
  - 模型目录表，列是模型、ID、Effort、默认 Effort。模型名后面可带「默认模型」「这次新增」两个标记；ID 用等宽字；Effort 写成「low · medium · high」；没有档位的写「没有 effort 档位」，默认一栏写「—」。手机上每个模型占三行：名字、ID、「Effort … 默认 …」。
  - 「这次新增」由页面比较这次刷新前后得出，离开页面就不再标。
- **Claude 的两份目录**：只有订阅时，标题是「模型目录 · N 个模型」。有 API Key 时分成「Claude 订阅 · 账号 · N 个模型」「Claude API · Key sk-ant-…7Qa2 · N 个模型」两段，订阅在前。API 那份和订阅完全相同时收成一行「和订阅的模型目录相同」，旁边一个「展开」；不同就直接列出。一次刷新两份一起查。
- **检查时间**：写「上次检查：3 分钟前」。这次检查没成功（离线、失败、暂停）、下面显示的是以前的结果时，后面加琥珀色的「旧结果」。从没检查成功过，写「还没检查成功过」。
- **各状态的文字**：

  | 状态 | 写法 |
  |---|---|
  | 没登录 | 「没有登录，读不到模型目录。在开发机的终端运行 `codex login`，然后点「刷新模型目录」。」 |
  | 没安装 | 只有第一行加一句：「开发机上没有找到 Antigravity 的命令行 `agy`。装好并登录以后，点「刷新模型目录」。」第二期加「没有安装，也就不能在这里更新。」 |
  | 检查失败，有旧结果 | 红点提示「刚才没有检查成功：原因。下面是 2 小时前的结果。」，表照常列出 |
  | 检查失败，没有旧结果 | 状态是「检查失败」，红点提示「没有检查成功：原因」，没有表 |
  | Claude 保护暂停 | 状态「已暂停」，琥珀色提示「Claude 保护暂停中：开发机上有 `~/.halt.claude`。暂停期间不检查、不刷新，也不能更新；下面是暂停前的结果。」 |
  | 设备离线 | 页签下一条：「Mac mini 2 天前离线，下面是它最后一次检查的结果。连上以后才能刷新、检查新版本。」（「检查新版本」第二期才有） |

- **刷新**：点了以后按钮变「正在刷新」并转圈，时间改成「正在检查 · 下面是 3 分钟前的结果」，表格不清空。设备离线、Claude 保护暂停、这个 Agent 正在更新时，按钮不能按，悬停写原因：「开发机离线，连上以后才能刷新」「Claude 保护暂停期间不能刷新」「更新完成后会自动刷新」。
- **刷新后的说明**放在这个 Agent 块里，点 ✕ 或离开页面就收起：
  - 有新增的模型时，标题「刚刚刷新 · 模型目录有变化」，正文「新增 Opus 5.6、Sonnet 5.6。之后按别名开的会话会用新模型。」，再加一句灰字「正在跑的会话不变。别名的指向变了的 Coordinator，Thread 里各记了一行。」
  - 目录有变化但没有新增：标题同上，正文写「不在目录里了：…」或「… 的 effort 变了」。
  - 目录没变：「刚刚刷新 · 模型目录没有变化」。
  - 刷新失败：红底「没有刷新成功：原因。」，下一句「下面还是 3 分钟前的结果。」
  - 不写这次涉及几个 Coordinator，也不写顺延。打开页面那次重查多半已经让别名跟过去了，按这次刷新算出来的数会和 Thread 对不上；顺延只记在 Thread 里。
- **Thread 里的一行**（`models_changed`，「系统」记录，不叫醒 Coordinator；第 3 条的跟随和重新打开时的跟随都记）：
  - 每个指向变了的别名一行：「opus 的指向从 claude-opus-5-5 更新到了 claude-opus-5-6」。
  - 有顺延时再加一行：「{谁}用的 {原文} 用不了了：{原因}。现在用下一项 {原文}（{模型} · {effort}）」。「谁」写 Coordinator、Worker 默认或 role 名，几个之间用顿号；「原因」写「{模型} 不支持 {effort}」或「模型目录里没有 {模型} 了」。
  - 最后一行灰字：「模型目录更新后改的：正在跑的 Worker 和 Coordinator 当前的会话不变，之后新开的 Worker、Coordinator 换会话以后才用新模型。」后面接「模型页面」链接。
  - 文字整行换行显示，不截断。界面文字里不出现 Router。
- **模型选择器底部**：新建 Coordinator、换会话时的模型选择器，最下面加一行「没看到新出的模型？到模型页面更新或刷新」，链接到 `/models`。
- **不列配置文件里的别名**：页面上不放「配置文件里的别名现在各指向哪个模型」。原因有两个：`coordinator-preference` 只解析这台设备的全局配置文件，项目自己的配置文件和会话里改过的都不在里面，用户最关心的那几个 Coordinator 会对不上；而且它还要读设备上的配置文件。想知道某个 Coordinator 现在用什么，看它自己的配置。
- **第二期 · 版本一格**：
  - 能更新：「2.1.347 · 有新版本 2.1.354」，后面是按钮「更新到 2.1.354」。
  - 其他情况分别写「· 已是最新」「· 正在查最新版本…」，或「· 查不到最新版本（原因）」加按钮「运行更新」。
  - 不能更新时只写原因、不放按钮：「Mac mini 离线，查不了最新版本，也不能更新」「Claude 保护暂停期间不检查，也不能更新」「检查失败，读不到版本」。命令行是某个应用自带的，写「0.179.0 · 随 ChatGPT 应用更新，不能在这里更新」（2026-12-23 加，[plan](../2026-12-22-codex-from-chatgpt-app.md)）。
  - 没安装的 Agent 不显示这一格。
- **第二期 · 确认框**（手机上是底部弹层）：
  - 标题「把 Claude Code 更新到 2.1.354？」。
  - 正文「会在开发机上运行 `claude update`，从 2.1.347 更新到 2.1.354。」
  - 进程数：「这台设备上现在有 4 条 Claude Code 会话的进程在运行，Vibench 不会停掉它们。」0 条时写「这台设备上现在没有 Claude Code 会话的进程在运行。」
  - 灰字「更新完成后会自动刷新模型目录，之后按别名开的会话就用新模型。可能要下载几百 MB，最长等 10 分钟。」
  - 按钮「取消」「更新到 2.1.354」。
  - 查不到最新版本时，标题改为「运行 Antigravity 的更新？」，正文「查不到最新版本。会在开发机上运行 `agy update`：有新版本就装上，没有就保持 1.6.1。」，按钮「运行更新」。
- **第二期 · 更新中**：版本一格写「正在更新到 2.1.354 · 已经 1 分 12 秒」并转圈，下面一条「正在开发机上运行 `claude update`。可以离开这个页面，回来仍能看到进度；完成后会自动刷新模型目录。」状态来自 Server，离开页面再回来照样显示。
- **第二期 · 结果**：
  - 成功：标题「刚刚更新到 2.1.354，并刷新了模型目录」；有新增时后面接「· 模型目录有变化」和上面刷新说明的正文。
  - 运行更新后版本没变：「刚刚运行了 agy update · 已经是最新，版本还是 1.6.1。模型目录没有变化。」
  - 失败：红底「更新没有成功（14:32）· 版本和模型目录保持原样，可以再试。」，下面是「命令输出的末尾」，版本一格的按钮变成「再试一次」。

### 不做的事

- 不做后台定时检查，也不在开 Worker 前向设备重查。Vibench 只通过已有的检查时机和页面上的刷新得知新模型；得知之前，别名仍指向它上一次知道的最新模型。
- 不改已经在跑的会话的模型。
- 不让用户填目录里没有的模型名来绕过命令行版本。
- 不替用户安装没装的 Agent，不做登录。
- 不自动更新 Agent，更新只在用户点了并确认之后。
- Issue 这一侧写死的 5.5 默认值（内置执行模型、Reporter 默认、新建 Issue 的默认）这次不动，另开一件事。
- 不改 `coordinator.yaml` 文件本身。

### 验收标准

第一期：

- 模型页面上能看到每台设备、每个 Agent 的安装、版本、登录状态和全部模型。
- 设备上的 Claude Code 换成带新模型的版本后，不重启任何服务，在页面上点 Claude 的刷新，新模型出现在列表里。
- 新模型一出现在列表里（不管是点了刷新，还是打开页面时已经查到），一个早就开着、配置里写 `opus` 的 Coordinator 不用任何操作：Thread 里出现「opus 的指向从 … 更新到了 …」，之后新开的 `opus` Worker 用的是新版本，在那之前就在跑的 Worker 仍是旧版本。
- 不经过模型页面也一样：命令行更新后，只要 Vibench 因为别的原因重新检查过这个 Agent（例如新建一个 Coordinator），原来开着的 Coordinator 的别名同样跟随。
- 同一个 Coordinator 里写了完整模型名的 role 不变。
- 目录没有变化时，不管检查多少次，任何 Coordinator 的 Thread 都不多出一行。
- 设备离线时页面显示旧结果并标明，刷新不能按。

第二期：

- 打开页面能看到每个 Agent 的当前版本和最新版本；有新版本时有「更新」。
- 点更新并确认后，设备上的命令行变成新版本，页面的版本和模型目录随之更新；目录里有了新模型，开着的 Coordinator 的别名随之跟随。
- 更新失败时页面写出原因，版本不变，可以再试。
- 更新期间和之后，更新前就在跑的会话照常工作。

## Tech Design

### 方案

**一、Server 每记下一份和上次不同的模型目录，就当场让这台设备上所有开着的 Coordinator 跟随。** Coordinator 里存的 `preference` 本来就保留了用户写的原文（`PreferredModel.text`），跟随就是拿新目录把每一条原文重新解析一遍，再走现有的 `applyPreference` 得到新的 `defaults`。之后开 Worker、开 Router 会话的代码照旧读 `defaults`，不用改。触发点只有一处：`AgentDirectory` 记下设备的回答的地方。

这样存着的结果始终等于「拿 Server 现在知道的目录解析原文」的结果：目录变化时跟随，新建、`set_preference`、「重新读取」时本来就按当时的目录解析，重新打开时补一次。所以任何时候按别名开 Worker 或换会话，用的都是 Server 已知的最新模型。

| 决定 | 理由 | 否决的备选 |
|---|---|---|
| 目录变化时一次改好存着的结果，不在每次开 Worker 时现算 | 读 `defaults` 的地方很多（开 Worker、开 Router 会话、`read_status`、页面上的 `meta.defaults`），存着的对了它们就都对；变化的那一刻也正好是记 Thread 那一行的时机 | 开 Worker、换会话时现算（要改每个读的地方，页面和 `read_status` 显示的仍是旧的，Thread 那一行没有合适的时机） |
| 任何原因带来的新目录都触发，不区分是不是页面上的刷新 | 用户在 Q8 里定的：只要中心节点知道了新模型，就一定用到。第一稿「只有页面刷新才跟随」因此作废 | 只在页面刷新时跟随（用户已否决） |
| 不为了更快得知而多查：不加定时检查，不在开 Worker 前重查 | 用户在 Q2 里定的，Q8 只改了「知道以后要不要再点一下」。实际上打开 Deck、选择器、模型页面都会顺带检查 | 定时检查；设备每次连上就查一遍 |
| 只重新解析存着的原文，不重读文件 | 不丢 `set_preference` 和换会话时做的临时改动。重读文件是「重新读取」的事 | 复用 `reload`（会丢掉会话里的改动） |
| 完整名字不跟随 | 写全了就是要钉住。现有解析规则里完整名字优先于别名，重新解析的结果自然不变 | — |
| 没查到目录的 Agent 保持原样 | 一次检查失败不该把本来能用的模型标成不能用 | 照新目录如实解析（没登录时全部作废） |
| 这是对 2026-12-15 配置方案的改动 | 那份 plan 定的是「启动时存快照，之后启动的 Coordinator 才用新的」，`effective.ts` 里有注释说明故意不重新解析。现在只对模型放开，role 的说明、工作方法、四项行为仍然是快照 | — |

**二、模型页面的读取和刷新都用现有接口，第一期不加 HTTP 接口。** `GET /api/devices/:id/agents` 已经返回每个 Agent 的安装、版本、登录、账号、模型和 effort、检查时间、是否旧结果和错误；带 `refresh=1&agent=<Agent>` 就是只重查这一个。页面不显示「这次刷新让哪些 Coordinator 的别名变了」：跟随不由某一次请求触发（打开页面时的检查多半已经让别名跟过去了），按请求统计会和 Thread 对不上。

**三、版本检查和更新由 Dispatcher 做，各家用自己的更新命令。** 三家命令行都有 `update` 子命令（2026-12-22 在开发机上看过帮助：claude 2.1.347、codex-cli 0.179.0、agy 1.6.1）。Server 不碰用户的机器，所以加两条协议命令，Dispatcher 按 Agent 分给各自的驱动。设备侧只认识 Agent，不涉及业务的名字。

| 决定 | 理由 | 否决的备选 |
|---|---|---|
| 更新就是运行各家自己的 `update` | 安装方式各不相同（独立安装、包管理器），命令行自己知道怎么更新 | Vibench 自己下载替换二进制 |
| 最新版本查不到时返回 null，照样允许点更新 | 三家都没有公开的「只查不装」参数，查法要在实施时逐家试出来，可能有的查不了 | 查不了就不给更新 |
| 更新前只确认、不拦 | 独立安装的 claude 和 codex 把各版本放在不同目录，在跑的进程不受影响；用户急着用新模型时不该被空闲的会话挡住 | 有会话在跑就不让更新 |
| 版本检查结果在 Server 内存里留 10 分钟 | 「打开页面时检查」不该每次都起三个进程、发三次网络请求 | 每次打开都查 |

### 数据变动

- 不改表结构。`crd_coordinators` 的 `preference`、`defaults` 两列的内容在跟随时被改写，结构不变。
- Thread 多一种 `system.event`：`models_changed`（见接口变动）。旧 Web 不认识它，所以第一期虽然不加 HTTP 接口，仍要加 `API_VERSION`。
- 版本检查结果和正在进行的更新只放 Server 内存，重启后重新查。

### 接口变动

**Coordinator 包**（`packages/coordinator`）

```ts
// 对一个开着的 Coordinator，用 catalog 重新解析 preference 里每一条 text。
// 没有变化时什么都不写，返回空的 moved、skipped。
followCatalog(id: string, catalog: AgentCatalog): { moved: ModelMove[]; skipped: ModelSkip[] }
```

**Server**（`apps/server/src/domain/agent-directory.ts`）

```ts
// 记下一份和上次不同的完整回答之后调用。同一份目录重复查到时不调用。
onCatalogChange?: (deviceId: string, agent: AgentId) => void

interface ModelMove { alias: string; from: string | null; to: string }   // alias 是 text 去掉 Agent 前缀和 effort 的部分
interface ModelSkip { text: string; problem: PreferredModel['problem']; model: string | null; usedBy: string[] }
```

**Thread entry**（`packages/http/src/coordinators.ts` 的 `system.event` 联合里加一项）

```ts
| { event: 'models_changed'; moved: ModelMove[]; skipped: ModelSkip[]; preference: CoordinatorPreference }
```

`expects: 'info'`，不叫醒 Router；Router 在下一批里读到。给 Router 的文字在 `packages/prompts`。

**HTTP**（都在 `packages/http` 声明，加 `API_VERSION`）

第一期没有新接口；页面的刷新是现有的 `GET /api/devices/:id/agents?refresh=1&agent=<Agent>`。

| 接口 | 期 | 返回 |
|---|---|---|
| `GET /api/devices/:id/agents/versions` | 二 | `{ versions: AgentVersion[] }` |
| `POST /api/devices/:id/agents/:agent/update` | 二 | 202，之后读上一条看进度 |

```ts
interface AgentVersion {
  agent: AgentId;
  current: string | null;          // 没安装是 null
  latest: string | null;           // 查不到是 null
  checkedAt: string | null;
  error?: ProtocolError;           // 这次检查为什么没结果
  sessions: number;                // 这台设备上这个 Agent 有进程在运行的会话数，给确认框用
  update: { state: 'idle' } | { state: 'running'; startedAt: string } | { state: 'failed'; at: string; output: string; error: ProtocolError };
}
```

实施时加了三处（第二期后端，2026-12-22）：`failed` 多一个 `error`，用来分清「更新命令失败」和「断线或超时，结果不明」；`agent.version` 的结果多一个可选的 `error`，说明为什么查不到最新版本，页面要写原因；`POST` 返回 `{ version: AgentVersion }`，页面不用再读一次。`latest` 可能比 `current` 旧（Claude Code 的 stable 频道），页面要按版本比较。

**协议**（`packages/protocol`，第二期，`PROTOCOL_VERSION` 46 → 47，先加示例消息）

| 命令 | 载荷 | 结果 |
|---|---|---|
| `agent.version` | `{ agent }` | `{ agent, current: string \| null, latest: string \| null, error?: ProtocolError }` |
| `agent.update` | `{ agent }` | `{ agent, before: string \| null, after: string \| null, output: string }`，`output` 是更新命令输出的末尾，最多 4 KB |

Dispatcher 的 `AgentDriver` 接口加 `version(signal)` 和 `update(signal)`。

### 风险与待定

- ⚠️ **2.1.354 报出的模型名还没看过。** 如果新模型的名字带 `[1m]` 这类后缀，不带后缀的 `opus` 按现有规则对不上它。第一期第一步先在更新后的命令行上看一次真实的目录，对不上就先改解析规则再做跟随。
- **三家都能只查不装**（2026-12-22 试过）：直接问各家安装脚本先问的那个发布地址，见 `kb/docs/claude-code-behavior.md`「命令行的版本与更新」。这些地址没有文档，变了就查不到最新版本，更新不受影响。包管理器（Homebrew、npm）装的返回 null 和原因。
- **更新不打扰在跑的进程**（2026-12-22 用临时目录里的副本试过，三家都是）：更新前开的 claude、`codex app-server`、`agy acp` 在更新后照常应答。⚠️ 没试过的是包管理器装的命令行，和 codex 重启它自己的后台服务。
- **本机关了 Claude Code 的自动更新（`DISABLE_AUTOUPDATER=1`）时，手动 `claude update` 照常工作**（同一次试验）。
- **更新按钮会把命令行带到 Vibench 没验证过的版本。** Claude 的行为是按版本记录的（`kb/docs/claude-code-behavior.md`），Codex 有契约检查，Claude 没有版本门槛。这次不加门槛；更新后出问题只能在终端里装回旧版本。
- **dev 和 live 共用同一份命令行。** 在 dev 或 `pnpm stack` 的页面上点更新，live 之后新开的会话也用新版本。自动化测试一律用替身命令行；对真实命令行的更新只做一次，做之前问用户。
- **更新可能要下载几百 MB。** `agent.update` 的等待时限定 10 分钟；连接断了结果就丢了，更新在设备上继续跑完，页面先写失败，重新检查到的版本变了就算成功。
- **Router 当前会话不变。** 目录更新后 Router 自己要到下一次换会话才用新模型，Thread 那一行要让人看得出这一点。
- **「一定用到最新」以 Server 知道的为准。** Server 重启后、第一次检查这个 Agent 之前，存着的还是重启前的结果；用户在终端更新了命令行而 Vibench 还没重新检查时也一样。打开 Deck、选择器或模型页面都会带来一次检查，所以实际窗口很短；要彻底消掉只能加定时检查，这次不做。
- **目录变少时别名也会跟着往回指**（命令行被装回旧版本、账号的可用模型变了）。Thread 里同样记一行，说法不变。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- **目录从哪来**：`apps/dispatcher/src/agents/claude/sdk-driver.ts` 的 `inspectWith` 起一个 claude 进程，读 `supportedModels()`，模型 ID 取 `resolvedModel ?? value`。`claudePath` 每次调用现找，命令行换了版本不用重启 Dispatcher。Codex 是分页的 `model/list`，agy 是 `agy models`。
- **Server 的缓存**：`apps/server/src/domain/agent-directory.ts`。`list()` 按设备 + Agent 缓存 60 秒，`refresh` 强制重查；`answers` 留着每个 Agent 最后一次完整回答，`agentCatalog()` 同步读它。Claude 的 API Key 目录另按用户缓存（`<设备>:claude:api:<用户>`）。
- **谁会触发重查**：`GET /api/devices/:id/agents`、Issue 开工的 `resolveSelection`、`CoordinatorService.readCatalog`（新建、`initial_instructions`、`set_preference` 的 reload、换会话选「跟随配置文件」）。开 Worker（`workers/registry.ts` 的 `openWorker` → `chooseAgent`）和 `read_status`（`board.ts`）只读 `agentCatalog()`。
- **别名怎么解析**：`packages/coordinator/src/preference/resolve.ts` 的 `resolveModel`。完整名字优先；否则按 `-` 分段匹配，同一家同一族里取版本最高的；后缀（`[1m]`）要相同；effort 不在这个模型的列表里就是 `unsupported_effort`，这一项作废。
- **解析结果存在哪**：`effective.ts` 的 `effectivePreference` 把每条原文变成 `{ text, choice, problem }` 存进 `preference`；`runtime.ts` 的 `applyPreference` 取每个列表第一个可用的，得到 `defaults`（router、default、各 role）。`changePreference` 是唯一的写入口，有三种：`patch`、`reload`、`followFile`。`patchPreference` 的注释写明不重新解析没动过的别名。旧 Coordinator 的 `preference` 是 null（`legacy()`），里面全是完整名字。
- **Thread 里已有的同类事件**：`preference_changed`（`runtime.ts` 写入；`composer/batch.ts`、`composer/brief.ts` 给 Router；Web 在 `apps/web/src/lib/coordinator-thread.ts`；Storybook 假 Server 在 `apps/web/src/storybook/fake-server/coordinators.ts`）。
- **页面**：新版界面的路由在 `apps/web/src/app/routes.tsx` 的 `CoordinatorLayout` 下。设备详情页的 Agent 一块是 `features/devices/AgentList.tsx`，只有版本、账号、额度，没有模型。`/v1/agents` 是账号级的 Claude 运行方式，和这次的页面不是一回事。
- **长时间的命令**：`gateway.sendCommand` 的第四个参数是等待时限，`device.check` 用了 60 秒。Dispatcher 这边的期限在 `privacy.ts` 的 `withDeadline`。

### 逻辑变动

**第一期**

- `packages/coordinator/src/preference/`：新增跟随的纯函数（建议放 `effective.ts` 旁边）。对 router、worker、每个 role 的 `models` 逐条 `resolveModel(text, catalog)`；新结果的 `problem` 是 `catalog_unknown` 或 `agent_unavailable` 时保留旧的那一条；其余采用新结果。比较新旧 `choice` 得出 `moved`（按 alias、from、to 去重）和 `skipped`（原来能用、现在作废的，`usedBy` 是用到它的 router、worker 或 role 名）。
- `packages/coordinator/src/preference/runtime.ts`：`changePreference` 加第四种方式「跟随」，或另写一个同级的函数：跟随后 `applyPreference`；抛 `PreferenceError('unavailable')`（Router 没有可用模型）时整个不改；`moved`、`skipped` 都空时不写库、不记 entry；否则 `updateCoordinator` 并 `appendEntry` 一条 `models_changed`。`preference` 为 null 的旧行、不是 `open` 的行直接跳过。
- `packages/coordinator/src/index.ts`、`commands.ts`：对外的 `followCatalog(id, catalog)`。
- `packages/coordinator/src/composer/batch.ts`、`brief.ts`：`models_changed` 和 `preference_changed` 一样交给 Router。
- `packages/prompts/src/coordinator/`：`models_changed` 给 Router 的文字。每个 `moved` 一句「opus now points to claude-opus-5-6 (was claude-opus-5-5)」这类意思，`skipped` 写哪一项不可用、谁受影响；末尾一句说明只影响之后新开的 Worker 和下一次 Router 会话。改之前读 `kb/docs/agent-messages.md`，改完同步它。
- `apps/server/src/domain/agent-directory.ts`：`query()` 记下回答（`cache.set`，订阅的还有 `answers.set`）之后，拿这份回答的模型和各自的 effort 与同一个 key 上一份比较；没有上一份（Server 启动后第一次、hello 之后 API Key 那份被清掉）或者不同，就调 `onCatalogChange`。比较只看模型 ID 和 effort，不看版本、账号、显示名。
- `apps/server/src/domain/coordinators.ts`：`followCatalog(deviceId)`：找这台设备上 `open` 的 Coordinator，各自用 `agentCatalog(deviceId, createdBy, provider)` 取自己那份目录（provider 取 `defaults.router.provider`，和 `changePreference` 一致）调包的 `followCatalog`，对有变化的 `publishChange`。重新打开一个 Coordinator 之后对它调一次。
- `apps/server/src/runtime.ts`：把 `agentDirectory.onCatalogChange` 接到 `coordinator.followCatalog(deviceId)`。这里是错误边界：跟随抛错只记日志，不让这次目录检查失败。
- `packages/http/src/`：`models_changed`、`ModelMove`、`ModelSkip`。单独提交。同步 `apps/server/src/http/api-contract.ts`、加 `API_VERSION`、追加指纹。
- `apps/web`：新页面和路由（位置和布局按 design 的稿子）；刷新用现有的 API client 带 `refresh` 和 `agent`；`lib/coordinator-thread.ts` 加 `models_changed` 一行；Storybook 假 Server 跟上（清单 R1）。
- 文档：`kb/docs/server-api.md`（`models_changed`；「Coordinator 的 `meta.preference`」和「Agent 能力目录」两段里写明目录变化时别名跟随）、`kb/docs/coordinator/foundation/07-coordinator-worker.md`「Agent 和 Model」、`kb/docs/web/agent-config.md`、`kb/docs/glossary.md`（「模型目录」一条补上页面和跟随）、`kb/docs/agent-messages.md`、`kb/docs/server-internals.md`（`agent-directory.ts` 多了一个通知）。

**第二期**

- `packages/protocol`：`fixtures/valid/` 加 `command.agent.version.json`、`result.agent.version*.json`、`command.agent.update.json`、`result.agent.update*.json` → `commands.ts` 的 zod → `pnpm gen:schema`，`PROTOCOL_VERSION` 47。单独提交。
- `apps/dispatcher/src/agents/interface.ts`：`AgentDriver` 加 `version`、`update`。
- `apps/dispatcher/src/agents/claude/`：两个进程都经 `process.ts` 的 `spawnClaude`（代理、`ClaudeGuard`、`RecordProcess`），环境用 `claudeEnvironment(proxy, withoutClaudeAuth(agentEnvironment()))`。保护暂停时拒绝。
- `apps/dispatcher/src/agents/codex/`、`agy/`：`update` 经 `stdio-rpc.ts` 同一套进程起停和登记；agy 经 `agy/process.ts`（只认 `agy_proxy`）。
- `apps/dispatcher/src/dispatcher.ts`：分发两条新命令；`stopping` 时回 `shutting_down`；同一个 Agent 同时只跑一个 `update`。`agent.update` 的期限 9 分半，`agent.version` 20 秒。
- `apps/server/src/domain/`：新的小服务（建议 `agent-versions.ts`）：按设备 + Agent 缓存 `agent.version` 的结果 10 分钟；记正在进行的更新；`agent.update` 成功后清掉这个 Agent 的版本缓存，强制重查一次这个 Agent 的模型目录（目录变了，第一期的通知自然带来跟随，这里不另调）。`sessions` 从设备的进程采样（`monitor.state`）里数这个 Agent 带 `sessionId` 的进程组。Claude 保护暂停时不发命令（照 `claude-guard.ts` 的 `guardCommand`）。
- `apps/server/src/http/`：两条新路由，`api-contract.ts`、`API_VERSION`、指纹。
- `apps/web`：页面上加版本、检查中、有新版本、确认框、更新中（`running` 时每几秒重读）、失败的输出。
- 文档：`kb/docs/dispatcher-protocol.md`（v47）、`kb/docs/dispatcher-internals.md`、`kb/docs/server-api.md`、`kb/docs/claude-safety.md`（更新进程同样走代理和暂停门禁）、`kb/docs/claude-code-behavior.md`（记下试出来的只查不装的办法和更新对在跑进程的影响）。

### 实施步骤

设计（先做，和第一期后端并行）：

- [ ] design 出模型页面的稿子，放 `mockups/`，定下来的界面规则写进「功能与交互」末尾的「界面」一段。稿子 `mockups/model-page.html` 的第一版用户已批准，按 Q8 的改动出第二版（去掉「点刷新才跟随」的说法和刷新后按 Coordinator 统计的反馈）。

第一期：

- [x] 在装了 2.1.354 以上 Claude Code 的环境里看一次真实目录，确认新模型的名字和 effort，`opus`、`sonnet` 解析到它；对不上先改 `resolve.ts`（先写失败的例子）。
- [x] Coordinator 包：跟随的纯函数和测试 → `followCatalog` 和 `models_changed` entry → 给 Router 的文字。
- [x] `packages/http` 的类型（单独提交）。
- [x] Server：目录变化的通知、`followCatalog(deviceId)`、重新打开时补一次、契约和版本。
- [x] Web：页面、刷新、Thread 那一行、假 Server。
- [ ] 文档，和代码同一个提交。

第二期（第一期合入之后）：

- [x] 逐家试出只查不装的办法，试更新对在跑进程的影响，结果记进 `kb/docs/claude-code-behavior.md` 和本 plan 的「风险与待定」。脚本放 `tmp/2026-12-22-model-refresh/`，只用临时目录里的替身安装，不动本机真实的命令行。
- [x] 协议：示例消息 → zod → schema（单独提交）。
- [x] Dispatcher：三个驱动的 `version`、`update`，替身命令行的测试，编译后再跑一次。
- [x] Server：版本服务、两条路由、契约和版本。
- [x] Web：版本和更新的界面。
- [ ] 文档。

### 测试与验证

按代码的形状选：

| 对象 | 测试 |
|---|---|
| 跟随的纯函数（任意目录都要成立的规则） | property test，固定种子：存着的结果和现算的一致，即跟随后每条别名的结果等于拿同一份目录直接 `resolveModel` 的结果（目录里有这个 Agent 时）；目录里没有的 Agent 的条目原样不动；完整名字还在目录里就不变；连做两次第二次没有 `moved`、`skipped`。例子：5.5 → 5.6；`opus/xhigh` 而新版没有 xhigh，作废并顺延；`claude/claude-opus-5-5/high` 不动；Router 没有可用模型时整个不改 |
| `followCatalog` 命令 | 有变化时 `defaults` 更新并多一条 `models_changed`；没变化不写；旧行（`preference` 为 null）和已结束的不动；跟随前开的 Worker 的模型不变，之后开的用新模型；会话里用 `set_preference` 改过的 role 不丢 |
| 给 Router 的文字 | `packages/coordinator/test/messages/` 的样本 |
| 目录变化带来跟随（Server） | 假 Dispatcher 换一份目录后：用 `GET /api/devices/:id/agents?refresh=1&agent=claude` 触发，开着的 Coordinator 的 `defaults` 跟随并多一条 `models_changed`；换成由新建另一个 Coordinator 触发，结果相同；同一份目录再查一次不多记；检查失败时不跟随、旧结果还在；两个 Coordinator 只有一个用到这个别名时只有它多一条；Server 重启后第一份回答也触发；结束的 Coordinator 不动，重新打开后跟上；跟随抛错时目录检查照常返回 |
| 协议 | 示例消息的往返；旧版本握手被拒 |
| Dispatcher 的 `version`、`update` | 替身命令行（`test/support/` 里现有的假 claude、假 codex、假 agy 各加 `update`）：成功、失败带输出、超时被结束、保护暂停时拒绝、进程有登记、Claude 的环境带代理且不带继承来的 `VIBENCH_*`。等具体事件，不等固定时间；替身可执行文件复用，不每条用例新建 |
| 版本服务 | 假时钟：10 分钟内不重查；更新成功后缓存作废并触发刷新；更新失败状态是 `failed` 带输出 |
| 页面 | design 定稿后按 `kb/docs/storybook.md` 判断是否算核心页面；算的话一个故事覆盖有新模型、离线、更新中三种状态 |

收尾命令：每期 `pnpm test:remote unit --changed`、根目录 `pnpm typecheck`；改了页面跑 `pnpm test:remote stories`。第二期改了 Dispatcher，编译后的二进制要再跑一次替身命令行的更新（子进程和路径相关，测试通过不等于二进制可用）。

对着真实的 claude（用 `pnpm stack`，不用 dev 组；模型用 Sonnet）：

- 第一期：要在命令行更新前后各做一半，所以趁本机还是 2.1.347 时先做前一半。起 stack，新建一个配置里写 `sonnet` 的 Coordinator，开一个 Worker（此时是 5.5）。然后在本机运行一次 `claude update`（它同时影响 live，做之前问用户），不重启 stack，打开模型页面（不点刷新，等列表里出现 5.6；超过一分钟没出现再点 Claude 的刷新）。核对：列表里出现 5.6；那个 Coordinator 的 Thread 里有「sonnet 的指向从 … 更新到了 …」；新开的 Worker 观测到的模型是 5.6；原来的 Worker 仍是 5.5。用户在这之前已经自己更新了命令行的话，前一半改用假 Dispatcher 的目录替换来覆盖（上表「目录变化带来跟随」一行），真实环境只核对新开的 Worker 是 5.6。
- 第二期：`kb/docs/verification-steps.md` 的第 4–7 步（创建 Issue、回合进行中、回合结束、追加消息）在更新后的命令行上走一遍，确认会话照常；再走第 9 步（工作中重启 Dispatcher 自动恢复），确认更新前开的会话恢复时用新命令行也能接上。真实的 `update` 只对用户同意更新的那一家做一次。

按 `kb/docs/reliability-checklist.md` 要对的项：R1（假 Server 跟上新接口和新 entry）、R7（「指向从 … 更新到了 …」的文字只在一处推导）、R8（更新进程的环境）、R12 和 R13（更新进行中停 Dispatcher：进程按登记结束，Server 把状态记成失败而不是一直「正在更新」）。
