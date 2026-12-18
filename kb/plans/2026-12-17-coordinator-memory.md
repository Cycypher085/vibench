---
created: 2026-12-17
tags:
  - coordinator
  - memory
  - roles
  - prompts
---

# 记忆：用户说过一次的做法，之后的 Coordinator 和 Worker 都知道

> 状态：第六版，等用户认可。比上一版改了三处：项目记忆照 Claude Code 的架构来，每条有标题，平时只读「标题 + 一句要点」，需要时展开全文；给 Agent 的说明照 Claude Code 的原文写，原文在旁边的单独文件里；用户刚定的两条（去掉 `instructions`，只对导入过的仓库关自带记忆）已落进去。规划 T50，Issue #130，认可后再建实施的 Task。

## PRD

### 背景

用户在使用中会说出两类该留下来的话：

- **某类 Worker 该怎么工作**，例如「UI 改动不做详细自动化核对，截一两张图就行」。
- **这个项目要注意什么**，例如「发布前先问我」。

现在 Coordinator 只能把前一类写进自己的临时配置，结束就没了。后一类没有地方放。

用户划的分界是这份 plan 的前提：role 的 `description` 给 Coordinator 看，说明什么时候用这个 Worker；这类做法给 Worker 自己看，说明它该怎么工作。项目的注意事项则两边都要知道。

### 现状：role 的 `instructions`

`coordinator.yaml` 里每个 role 可以写 `instructions`，开 Worker 时写进它的系统说明，三家 Agent 都带。它和角色记忆是同一种东西，但用起来有三个毛病：

1. **留下一句话太重**：要开一个 Worker 去改文件，再重新读取。只让 Coordinator 中途改的话，结束就没了。
2. **会整段盖掉**：12 月 17 日调整 `plan` 的模型时，Coordinator 写入了「默认用 Opus……」，原有的「交付结论和 plan 给用户审阅，不要实现」就没了，之后开的三个 plan Worker 都没收到。
3. **看不见**：页面和 Coordinator 读到的状态里都没有它，所以上面那次没有人发现（KI-183）。

所以用角色记忆取代它，不留两个入口。

### 现状：Claude Code 自带的项目记忆

Claude Code 默认会自己记东西，存在 `~/.claude/projects/<仓库>/memory/`。Vibench 开的 Claude 也一样，Codex 和 Antigravity 读不到。用户要求先照它的架构做，所以先看清它是怎么做的。

**它分两层：**

- **索引 `MEMORY.md`**，一条一行：`- [标题](文件) — 一句要点`。每次开会话整份读进去。
- **每条一个文件**，写全文：先写规则或事实，再写为什么（Why），再写什么时候用（How to apply）。Agent 需要时自己打开。

**它怎么告诉 Agent**（抓了 2.1.347 发出的真实请求，原文在哪见「参考：Claude Code 的原文」）：

- **何时写**：用户纠正了做法，或者认可了一个不寻常的做法；得知代码和 git 里看不出来的目标、限制；得知资料在外面哪里。写之前先看有没有已有的。
- **何时不写**：仓库里已经有的，只和这次对话有关的。用户让记这些，就问「哪一点是看不出来的」，记那一点。
- **何时读**：索引一直在眼前。觉得相关，或者用户提到以前的事，就打开全文（这句只写在老模型拿到的长版里）。里面提到的文件、开关，用之前先看现在还在不在。打开旧的一条时，会附一句「这是 40 天前记的」。

**在用户的机器上量过**（只数数量和长度）：

| | |
|---|---|
| 有多少 | 47 个仓库，共 392 条，最多的一个 51 条 |
| 索引的一行 | 标题一般 20 来个字符，最长 62；要点一般 90 个字符上下，最长 1161 |
| 全文 | 一半不到 860 个字符，最长约 9800 |
| 平时会不会展开 | 这个仓库近 30 天有 529 个会话，打开过全文的只有 44 个 |
| 记的是什么 | 项目情况 179 条，该怎么做事 142 条，资料在哪里 63 条，其余 8 条 |
| 能不能关 | 能。传 `autoMemoryEnabled: false` 后，索引和教它读写记忆的那段说明都不再出现。环境变量 `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` 也能关，设成 `0` 则会盖过前者，重新打开 |

这里有两点直接影响设计：

- **要点那一行自己就要把话说完。** 九成会话只看到这一行。
- **该记的不只是用户的要求。** 六成条目是项目情况和资料位置。

另外，什么都不做的话会有两份记忆：Claude Worker 同时读到两份，新的内容各记各的，另外两家只知道 Vibench 那份。

### 目标

用户说一句，Coordinator 当场记下。之后新开的 Coordinator 和 Worker，不管用哪家 Agent，该读到的都会读到。

### 功能与交互

**两种记忆，各记各的，各列各的。**

| | 项目记忆 | 角色记忆 |
|---|---|---|
| 属于谁 | 一个仓库，认它的路径 | 一个 role |
| 谁读到 | 这个项目里的 Coordinator 和所有 Worker | 这个 role 的 Worker，默认在所有项目。Coordinator 不读，要看时再列 |
| 例子 | 发布前先问我 | design：UI 改动截一两张图就行 |
| 一条的样子 | 标题、一句要点、全文 | 一段话，最多 500 字 |
| 平时读到 | 标题和要点，需要时按编号读全文 | 就是那段话 |
| 编号 | `PM1`、`PM2`…… | `RM1`、`RM2`…… |

一句话同时说到两个 role 时，各记一条，各有编号。

**项目记忆的一条**，照 Claude Code 的写法，文件名换成编号。平时读到的是这一行：

```text
- [发布前先问](PM7) — 每次发布之前先告诉用户要发什么，等用户同意再发
```

- **标题**：两到五个词，说这条讲的是什么。
- **要点**：一行，直接写规则或事实，只看这一行也能照做。不写成「关于发布的注意事项」这种目录。
- **全文**：规则或事实写完整，再写为什么、什么时候用。用户没说为什么就不写，不替他编。

标题、要点、全文由 Coordinator 来写，用户还是只说一句话。

**角色记忆不折叠，也没有标题。** 它的每一条都是这个 role 次次要遵守的，条数也少，开工时直接给全文。折叠起来，Worker 可能没打开就开工了。

**只追加，可以删。**

- 记下的内容不再改动。要纠正，就追加新的一条，旧的留着。
- 同一组里说法矛盾时，以后记的为准。
- 按编号删，删了就没了，编号不重用。只在用户要删时删，Coordinator 不自己清理。
- 记之前先看已有的，说过的不重复记。有矛盾就在回复里说，例如「记下了 RM7。RM3 说的相反，以后按 RM7，要删掉 RM3 吗？」

**角色记忆管到哪里，由每一条自己说。** 不给 role 定一个「全局还是项目」的设置，三种写法可以并存：

| 情况 | 怎么记 | 例子 |
|---|---|---|
| 这个 role 一向如此 | 直接记，所有项目都读到。拿不准时也用这种 | 截一两张图确认能用即可 |
| 只在某类工作里成立 | 还是所有项目都读到，条件写在话里 | 落地页这类静态页面，改完起本地预览 |
| 离开这个项目就没意义 | 这一条加「只在这个项目」的标记，别的项目读不到 | 起预览用 `preview.py` |

同一个 role 可以既有通用的，又有某个项目专有的，后者是补充。两者矛盾时，这个项目里以专有的为准。记完 Coordinator 会说明范围，说错了用户当场就能纠正。

**什么时候记。** 照 Claude Code 的说法，按来源分两种：

| | 记什么 | 要不要先问 |
|---|---|---|
| 用户说的 | 以后该怎么做：明说「记一下」，纠正了做法，或者认可了一个不寻常的做法。还有代码里看不出来的目标、限制、期限 | 不问，直接记。Coordinator 自己推出来的要求，先提出来，用户同意才记 |
| 干活时发现的 | 这个项目或它的环境的事实，Worker 核对过，仓库里没写，下一个 Worker 还会踩到。还有资料在外面哪里 | 也不问，直接记 |

- 记了就在回复里说：记了什么、编号、谁会读到。
- 只管眼前这件事的话不记，例如「这次先别跑测试」。
- 仓库里已经有的不记：代码结构、修过的 bug、git 历史、`AGENTS.md` 里的规矩。用户让记这些，就问哪一点是看不出来的，记那一点。
- 密码、密钥不记。
- 内容要离开这次对话也看得懂：不带 D32、T50 这类只在当前 Coordinator 里有意义的编号，「周四」写成具体日期。

**什么时候读全文。** Coordinator 和 Worker 的系统说明里有全部标题和要点。手上的活和哪一条有关，或者用户提到以前的事，就按编号读全文。读到的全文带着哪天记的、过了多少天，并提醒先核对里面提到的文件和命令还在不在。

**导入 Claude Code 的项目记忆。**

- **导入什么。** 每个文件成为一条项目记忆。标题和要点取自 `MEMORY.md` 里它那一行，全文是整个文件，都原样保留，长的也不截短。日期用原文件的日期。原文件不动。
- 没进索引的文件（392 条里有 2 条），用它自己写的名字和一句话简介当标题和要点。
- **不分角色。** 全部进项目记忆。里面有些话其实是说某类 Worker 的，用户可以之后告诉 Coordinator 挪过去。
- **一次导入一个仓库的全部**，不逐条勾选。不要的导入后再删。
- **设置向导里**，第 5 步「第一个项目」下面列出记过东西的仓库和各自的条数，默认全选，一次导入，也可以跳过。还没加进 Vibench 的仓库也能导入，以后加进来时记忆已经在了。没有可导入的就不显示。
- **之后**，添加项目时，以及 Coordinator 名字的卡片里，都会写「Claude Code 在这里记过 50 条」和「导入」。向导早已走完的用户从这里导入。
- **导入前说清楚**：「导入后，Codex 和 Antigravity 也会读到这些内容」。现在只有 Claude 读得到，导入后它们会发给另外两家的模型。

**导入之后只维护一份。**

| 在哪里用 Claude | 导入前 | 导入后 |
|---|---|---|
| Coordinator 和它的 Worker | 用自带的，也读 Vibench 的 | 只用 Vibench 的，自带的不读也不写 |
| 单独开的 Issue | 用自带的 | 不变，因为它们读不到 Vibench 的记忆 |
| 用户在终端里开的 claude | 用自带的 | 不变，Vibench 不碰用户的 Claude 设置 |

- 没导入就不关，否则 Claude Worker 会突然忘掉以前记过的。还没有自带记忆的新仓库也不关：Claude Worker 照旧自己记，卡片会提示可以导入，导入之后才只剩一份。
- 终端里的 claude 之后又记了新的，卡片写「Claude Code 又记了 3 条」，再点一次「导入」只带来新的和改过的。改过的文件换成新的一条，它的旧一条删掉，免得列表里出现两个同样的标题。在 Vibench 里删掉的不会因此回来。
- 代价是 Coordinator 里的 Claude Worker 不再自己悄悄记东西。三家 Agent 的 Worker 都会收到一句话：发现值得留、仓库又没写的，写在回复里，由 Coordinator 来记。

**在哪里看。** 点 Coordinator 的名字，卡片里：

- **项目记忆**单独一节，每条显示标题和要点，点开看全文。导入来的标「来自 Claude Code」。没有时写「还没有项目记忆。告诉 Coordinator 这个项目要注意什么，它会记在这里」。
- **角色记忆**跟着 role 走：展开一个 role 就看到它的记忆，只在这个项目的标「只在这个项目」。有记忆的 role 收起时也写「N 条记忆」。配置里已经没有的 role，如果还有记忆，列在最后。
- 两种都写编号和哪天记的，旁边是「删除」。

也可以直接问 Coordinator「这个项目记了什么」「design 记了什么」。

**Coordinator 什么时候读到项目记忆。** 每次开新会话时，写在它的系统说明里，不进简报。它据此安排工作，例如记了「发布前先问我」，它就不会直接派人发布。记下那一刻，当前的 Coordinator 本来就听到了。同一项目里别的开着的 Coordinator，要等自己下一次换会话才读到。

**已经开着的 Worker。** 它们不会自动收到。记下时，Coordinator 会看到哪些开着的 Worker 该读却没读到，由它判断：和手上的活有关就在下一条消息里带一句，无关就不打扰。Worker 以后换新会话时自然读到最新的。

**去掉 `instructions` 之后。** `coordinator.yaml` 只剩「有哪些 role、什么时候用、用什么模型、有什么权限」，怎么工作都在角色记忆里。

- 现有的内容各有去处，见「`instructions` 现有内容的去处」。
- 文件里还写着它也能照常启动，只是不再生效。配置卡片上写明：「`instructions` 已不再使用。告诉 Coordinator 这类 Worker 该怎么做，它会记成角色记忆」。
- 只想这一次换个做法，直接跟 Coordinator 说，它写在给 Worker 的消息里。
- 代价是做法不能再跟着仓库走。项目要让所有人的 Agent 都遵守的规矩，写进仓库的 `AGENTS.md`。

### 用户的决定

| # | 问题 | 决定 |
|---|---|---|
| 1 | 存在哪 | 存在 Vibench 里，不存成文件。一句话当场生效，个人习惯不会随仓库开源出去，也不受「项目配置整份替换全局配置」影响。代价是只能在 Vibench 里看和删，直接开的 claude、codex 读不到 |
| 2 | 角色记忆的范围 | 默认所有项目，明显只针对当前项目的除外 |
| 3 | design、ui-develop 已定的两段 | 先写进 `~/.agents/coordinator.yaml`，已写好。记忆上线后转成角色记忆 |
| 4 | 「改完起本地预览，把地址报上来」管多大范围 | 只用在落地页这类静态页面。产品界面走 dev 环境，所以 ui-develop 那段不带这句 |
| 5 | 记忆的机制（对 A42-2 的意见） | 记项目记忆和记角色记忆是两个接口，列出也分开；只追加，不改写；每条有自己的编号，可以删 |
| 6 | 项目记忆给谁读 | Coordinator 也要读 |
| 7 | 去掉 role 的 `instructions` | 去掉。「这类 Worker 该怎么工作」只由角色记忆承载 |
| 8 | Claude Code 自带的项目记忆 | 用户要求：能导入，设置向导里就提供；记忆按仓库路径存，不强关联项目表 |
| 9 | 怎样避免两份 | 只对导入过记忆的仓库关掉 Claude Code 自带的，且只关 Coordinator 里的会话。没导入的不动，单独开的 Issue 照旧 |
| 10 | 项目记忆的架构 | 先模仿 Claude Code，不另外设计：每条有标题，平时读「标题 + 一句要点」，Coordinator 和 Worker 需要时展开全文 |
| 11 | 干活时发现的项目事实，记之前要不要问 | 不问。Coordinator 直接记，记了在回复里告诉用户，用户看到不对可以删。Claude Code 就是自己记的，关掉它之后，这类内容没有别的地方留 |

### `instructions` 现有内容的去处

| 现有内容 | 去处 |
|---|---|
| 全局配置的 design、ui-develop 两段 | 各记一条角色记忆，所有项目，文字见下 |
| 全局配置的 plan「交付结论和 plan 给用户审阅，不要实现」 | 并进 plan 的 `description`。它说的是这个 role 交什么，Coordinator 选人时也该知道 |
| 内置配置的 plan 那句 | 同上，并进内置的 `description` |
| 内置配置的 develop、ui-develop、core-develop「看不到页面或文档的改动，交一份前后对比」 | 改成所有 Worker 都有的交付规则，和提交 Artifact 的规则放在一起 |

用户自己的配置在发布之后改：先由 Coordinator 记下两条，确认新开的 Worker 读得到，再备份并改文件。两条记忆的文字：

design：

```text
UI 的设计和改动不做详细自动化核对：截一两张图确认能用即可，需要细看的交给用户在浏览器里确认。落地页这类静态页面，改完就生成页面、起本地预览服务，把地址报给 Router，让用户尽快看到效果。
```

ui-develop：

```text
UI 的改动不做详细自动化核对：截一两张图确认能用即可，需要细看的交给用户在浏览器里确认。
```

### 不做的事

- 不另做「Coordinator 的记忆」。只和一个项目有关的写项目记忆；所有项目都这样派活的写 `guidelines`，用哪个模型写 `models`。
- 不让 Worker 写记忆，只能读。几个 Worker 同时写容易重复，也没有人告诉用户记了什么。Worker 的发现写在回复里，由 Coordinator 记；该进仓库的事实照旧写进仓库文档。
- 不记「用户是谁」。Claude Code 有这一类，但它不属于某一个项目。导入时带过来的照样留着。
- 不做修改、合并、自动总结、自动过期和搜索，也不自动挑出相关的条目塞进对话。
- 不和 Claude Code 自带的记忆双向同步，只从它那里导入，不写回去。
- 不改用户的 Claude 设置，不删它的记忆文件。
- 不管 Codex 自带的记忆：它默认关着，这台机器上也是关的。
- 不在页面上新建，只能看和删。

### 验收标准

1. 说「以后 UI 改动截一两张图就行」，Coordinator 当场给 design 和 ui-develop 各记一条，告诉用户编号，没有开 Worker 去改文件。
2. 结束这个 Coordinator，在另一个项目新开一个，它的 design Worker 读到 design 那条，develop 读不到。
3. 每条项目记忆都有标题、要点和全文。在这个项目里，新开的 Coordinator 和三家 Agent 的 Worker 都读到标题和要点，别的项目读不到。记了「发布前先问我」，新开的 Coordinator 收到发布的要求会先问。
4. 同一个 role 记一条通用的、一条只在这个项目的：这个项目里两条都读到，别的项目只读到通用的。
5. 说法变了时追加新的一条，旧的原样还在，Worker 按新的做。用户说删才删，别的编号不变。
6. 问「这个项目记了什么」只列项目记忆，问「design 记了什么」只列 design 的。
7. 项目有自己的 `coordinator.yaml` 时，两种记忆照样生效。
8. Coordinator 换新会话，项目记忆只在系统说明里出现一次，简报里没有任何记忆的内容和相关调用。角色记忆两处都没有。用户当时的原话照旧保留。
9. 说「这次先别跑测试」不会被记下。说「这次规划用 Opus」只改模型，不会变成记忆。
10. 卡片上项目记忆单独一节，角色记忆在各自的 role 下面。删掉一条后，新开的 Worker 不再读到。
11. 写着 `instructions` 的旧配置照常启动，卡片说明它不再使用。内置配置里没有它，plan Worker 仍然知道只交 plan、不实现。
12. 向导里选两个仓库导入，其中一个没加进 Vibench。之后把它加进来，新开的 Coordinator 直接读到那些记忆。
13. 导入过的仓库里，三家 Agent 的 Worker 读到的标题和要点跟 `MEMORY.md` 里的一样，也能按编号读到全文。Claude Worker 的上下文里没有自带的 `MEMORY.md`，说「记住……」也不往那个目录写。
14. 没导入的仓库里，Claude Worker 照旧读自带的记忆。单独开的 Issue 和终端里的 claude 始终不受影响。
15. 终端里的 claude 新记一条后，卡片提示有新的，再导入只多这一条。改过的文件导入后只剩新的那条。删过的不回来。
16. 从 Vibench 删掉项目再按同一路径加回来，项目记忆还在。
17. 问一件只写在全文里的细节，Coordinator 和 Worker 会先按编号读全文再答。读到的全文写着哪天记的。

## Tech Design

### 方案

Server 加两张表，各配一套记、列的工具和接口，删除按编号。开 Worker 会话时，从两张表里各取该读的，接在系统说明末尾；开 Router 会话时只取项目记忆。项目记忆只放标题和要点，全文经 `read_project_memory` 读。同时去掉 role 的 `instructions`。

**项目记忆：从 Claude Code 照搬的，和要改写的。** 它存成文件，由同一个会话又写又读。我们存在库里，由 Router 写、三家 Agent 读。只在这两点碰到的地方改写。

| Claude Code 的做法 | 我们 | 原因 |
|---|---|---|
| 一条只记一件事，分索引和全文两层 | 照搬 | |
| 索引行 `- [标题](文件) — 要点` | 照搬，文件名换成编号 | 三家 Agent 不都能读那个目录，编号对谁都一样 |
| 全文写规则或事实、Why、How to apply | 照搬 | 知道为什么，碰到没写到的情况才好判断 |
| 该记什么、不该记什么，日期写成绝对日期 | 照搬，去掉「用户是谁」 | 它不属于某一个项目 |
| 索引最多读 200 行 | 照搬成每个仓库最多 200 条 | 我们满了就拒绝，不悄悄截掉 |
| 打开旧条目时说明过了多少天，先核对再用 | 照搬，随全文返回 | |
| 分两步写：先写文件，再往索引加一行 | 改成一次调用 | 索引由 Server 用标题和要点拼出来，不会漏加，也不会和全文对不上 |
| 文件头的 `name`、`description`、`type` | 不要 | 编号代替名字；简介和索引那一行是同一件事写两遍；类型在读的时候用不上，只当成「该记什么」的说明 |
| 条目之间用 `[[名字]]` 互相指 | 新写的直接写编号 | 编号不会变。导入来的保留原样，读全文时另附「`[[名字]]` 是 PM12」。现有 391 处里 329 处对得上 |
| 用 Read 打开文件 | `read_project_memory` | 三家 Agent 都有 Coordinator 的工具 |
| 更新已有的文件 | 只追加，旧的由用户决定删不删 | 用户已定 |
| 每个会话自己写 | 只有 Router 写 | 见「不做的事」 |
| 程序里还有一套：另请一个模型挑出相关的条目，把全文塞进对话 | 不做 | 每次多花一次模型调用；这台机器上抓到的请求和近 30 天的会话里也没见它出现 |

| 决策 | 理由 | 没选的做法 |
|---|---|---|
| 项目记忆和角色记忆分两张表、两套工具 | 它们属于不同的东西，用户要求分开记、分开列。每个工具的参数也因此简单，Router 不用靠「给没给 role」来表达记的是哪一种 | 一张表加两个条件、一个工具带参数（A42-2 的做法，用户否定） |
| 只有插入和删除，代码里没有更新 | 用户要求只追加。也不会再出现这次「整段盖掉、没人发现」的事 | 带 `replaces` 的改写 |
| 一条角色记忆只属于一个 role | 列出和删除都能对着 role 来。实际的两段话，两个 role 的文字本来就不一样 | 一条记忆挂多个 role |
| 「只在这个项目」是单条上的可选标记，其余条件写在话里 | 标记只负责「别的项目读不到」。更细的条件 Worker 读得懂，不用程序建模 | role 级别的全局 / 项目开关；项目名单 |
| 删除只有一个工具，两种编号都收 | 编号的前缀已经说明是哪一种 | 两个删除工具 |
| 去掉 `instructions`，由角色记忆取代 | 两者都是「这类 Worker 该怎么做」，送到同一处。留两个入口，Router 要判断写哪边，用户要去两处找。去掉后 KI-183 的起因也没了 | 两个都留；或者记忆直接改 YAML：要保住注释和格式，还会被项目文件整份替换 |
| 旧文件里的 `instructions` 忽略并提示，不自动搬进记忆 | 读取配置不该顺带写数据，同一份文件会被多个 Coordinator 读，容易重复记 | 启动时自动导入 |
| 放在 `apps/server`，经现成的 host 工具和 `background` 接进去 | 记忆跨 Coordinator，而 `crd_` 表的主键都以 Coordinator ID 开头，有测试守着 | 放进 Coordinator 包 |
| 只写进系统说明，不写进首条输入和两种简报 | 一条会话里只出现一次，换会话时现查最新的 | 项目记忆放进 `read_status`：它会进 Router 简报，用户要求不占那里 |
| 已开着的 Worker 只列名单给 Router | 要不要打断取决于它手上的活，程序判断不了 | 自动群发或同步 |
| 键用设备加仓库根目录的路径，不引用 `projects` | 没加进 Vibench 的仓库也能先导入；删了项目再加回来，记忆还在。和 Claude Code 的认法一致，worktree 都算主仓库 | 外键指向 `projects` |
| 每条项目记忆都有标题、要点、全文，三样都必填 | 读的规则只有一条：看索引，要用就读全文。不用再标哪条有全文、哪条没有 | 全文可空，有的才标 `[more]`（A42-5 的做法） |
| 角色记忆不拆，整段进系统说明 | 每条都是这个 role 次次要遵守的，最多 30 条 | 也做成索引加全文 |
| 导入的标题和要点取自 `MEMORY.md` 的那一行 | 那一行就是写给 Agent 平时看的，392 条里 390 条有 | 用文件头的 `description`（A42-5 的做法），和用户平时看到的对不上；让模型重写：花额度，还会改掉原意 |
| 导入过的仓库才关自带记忆，按会话传给 Claude | 不丢已有的记忆，也不影响 Vibench 之外的用法 | 一律关掉；写进用户的 `settings.json` |
| 由 Dispatcher 找到并读出记忆文件 | Server 不碰用户的机器，路径规则和 `CLAUDE_CONFIG_DIR` 也只有设备侧知道 | Server 自己拼路径，用 `fs.read` 逐个读 |

Worker 收到的文字，没有内容的小节不写，全空就整段不写：

```text
# Memory
Kept from earlier work with this user. Follow it unless your Task or a message to you says otherwise. Where two entries disagree, follow the later one.

For your role:
- <角色记忆，通用的>

For this project, one line per entry. When your work touches one, read it in full with read_project_memory first. An entry says what was true when it was written: check that a file, command or setting it names still exists before relying on it.
- [<标题>](PM7) — <要点>
- [<标题>](PM12) — <要点>

For your role in this project:
- <角色记忆，只在这个项目的>
```

小节从通用到具体，节内按日期旧的在前（导入的用原文件的日期），所以「以后面的为准」一句话就同时说明了新的盖过旧的、具体的盖过通用的。

Worker 通用的回复规则里加一句，有没有记忆都在：

```text
If you found out something about this project that the repository does not record and the next Worker would have to find out again, say so in your reply.
```

Router 收到的文字，没有项目记忆就不写：

```text
# Project memory
Kept from earlier work with this user on this project, one line per entry, oldest first. Follow it when you plan, assign and reply, unless the user says otherwise now. Where two entries disagree, follow the later one. When something you are about to do touches an entry, or the user refers to earlier work, read it in full with read_project_memory first. An entry says what was true when it was written. New Workers get the same list, so do not repeat it to them.
- [<标题>](PM7) — <要点>
```

占多少：这个仓库现在的 49 条，索引一共 8490 个字符，估计两三千 token，和 Claude Code 现在读进去的一样多。

### 数据变动

新增三张表，加一个迁移，不动旧数据：

| `project_memories` 的列 | 说明 |
|---|---|
| `id` | 自增整数，删了不重用，显示成 `PM7` |
| `user_id` | Coordinator 的 `created_by`，只有这个用户的 Coordinator 读得到 |
| `device_id`、`project_path` | 必填，仓库根目录，和 `projects.path` 同一种写法 |
| `title` | 必填，一行。新记的最多 80 字 |
| `hook` | 必填，一行，就是索引里破折号后面的要点。新记的最多 300 字，说明里要求 150 字以内 |
| `body` | 必填，全文。新记的最多 1 万字。导入的是整个文件的原文，带文件头，超过 2 万字的文件不导入，在结果里点名 |
| `created_at` | 什么时候记的；导入的用原文件的修改时间 |
| `coordinator_id`、`entry` | 在哪个 Coordinator 的哪条调用里记的，导入的为空 |
| `source_file`、`source_name` | 可空，导入来的原文件名，和文件头里的 `name`（用来对上 `[[名字]]`） |

`role_memories` 有同样的 `id`（显示成 `RM7`）、`user_id`、`text`、`created_at`、`coordinator_id`、`entry`，另有必填的 `role`。`device_id` 和 `project_path` 可空，空是所有项目，有值是只在那个仓库。

`claude_memory_imports` 每个用户的每个仓库一行：`user_id`、`device_id`、`project_path`、`seen`（读过的文件名和内容哈希）、`updated_at`。只有导入时才写，有这一行就表示「只用 Vibench 的」。再次导入时跳过 `seen` 里有的，所以删过的不会回来；同一个文件名换了内容，就插入新的一条、删掉旧的一条，在一个事务里做。

- 上限：每个仓库 200 条项目记忆，和 Claude Code 读索引的行数上限一样；每个 role 通用的 30 条，在每个项目专有的 30 条。满了就拒绝，列出现有的，让 Router 问用户删哪些。
- 删除是真删，Thread 里仍有当时的调用。删除项目不删记忆，同一路径加回来就接上。

**`coordinator.yaml`**：role 去掉 `instructions`。文件里出现时给一条专门的提示（文字见 PRD），不算写错。`crd_workers.role_instructions` 不再读写，列先留着：删列之后就不能回滚到上一个版本。已有快照里多出的字段忽略。

### 接口变动

**Router 的五个工具**，另有一个读全文的给 Router 和 Worker

```ts
remember_for_project({ title: string, hook: string, body: string })
remember_for_role({ role: string, text: string, this_project_only?: boolean })
list_project_memories({})
list_role_memories({ role?: string })
forget_memory({ id: string })             // PM7 或 RM7
read_project_memory({ id: string })       // Router 和 Worker 都有，返回标题、要点、全文和日期
```

- `role` 必须是当前配置里有的名字。`list_role_memories` 例外，配置里已经没有的也能列；不给 `role` 时按 role 分组列出全部。
- 两个 `remember_for_*` 返回新编号、谁会读到，以及该读却没读到它的开着的 Worker。`remember_for_role` 另外返回这个 role 已有的几条；项目记忆的索引已经在 Router 的系统说明里，不再整份返回，只列开会话之后别处新加的。
- `list_project_memories` 返回和系统说明里一样的索引，是此刻最新的。
- `title` 和 `hook` 里有换行就拒绝。
- `read_project_memory` 返回的全文前面带一行，照 Claude Code 的做法：`Saved 2026-11-08, 40 days ago. It says what was true then. Check files, commands and settings it names before relying on them.` 全文里有 `[[名字]]` 而且对得上的，末尾列出各是哪个编号。
- 当前项目取自 Coordinator，不由 Router 填。角色记忆列出通用的和只在当前项目的。
- `forget_memory` 和 `read_project_memory` 只认列得出来的，别的按不存在拒绝。

工具说明（措辞可微调，意思不变）：

```text
remember_for_project:
Keep one rule or fact about this project for every Worker opened here later, and for yourself in later sessions and Coordinators.
title: two to five words naming the subject.
hook: one line under 150 characters that can be followed on its own. State the rule or fact itself, not what the entry is about. It is always in context, and most readers read nothing else.
body: the rule or fact in full, then "Why:" with the reason, then "How to apply:" with when and where it holds. Leave out Why if you were not told. Refer to other entries by ID.
Worth saving: how the user wants work done here, from corrections and from choices they approved; goals, constraints and deadlines the code and git history do not show; facts about the project or its environment that a Worker found and checked and the next one would have to find again; where to look outside the repository.
Not worth saving: what the repository already records (code structure, past fixes, git history, AGENTS.md) and what matters only to the current Task. If the user asks for one of those, ask what was not obvious about it and save that. Never save passwords, keys or tokens.
When a Worker reports such a fact, save it in the turn you read the report. Do not ask the user first. Say in your reply what you saved.

remember_for_role:
Keep something the user said about how Workers of one role should work, for every Worker of that role opened later. It reaches all projects. If it holds only for some kind of work, say so in the text. Set this_project_only when it means nothing outside this project. Call once for each role.

两个都接：
Save it in the same turn when the user asks you to remember something or says how work should be done from now on, not only for the current Task. Do not ask first. Say in your reply what you saved, its ID and who will read it. Attribute to the user only what they said. Propose a rule you inferred and save it once they agree. Check the existing entries and do not save the same thing twice. Entries are never edited. To correct one, add another, tell the user which earlier entry disagrees and offer to delete it. Write absolute dates. Leave out T, Q, D, A and E numbers. Which role or model to use belongs in set_preference or coordinator.yaml.

forget_memory:
Delete one entry by its ID when the user wants it gone.
```

**`set_preference`**：`roles` 去掉 `instructions`。传了就拒绝，并指向 `remember_for_role`；只管这一次的，写在给 Worker 的消息里。

**HTTP**（`API_VERSION` 加一）

| 接口 | 说明 |
|---|---|
| `GET /api/projects/:projectId/memories` | `{ memories: { id, title, hook, body, createdAt, fromClaudeCode }[] }`，页面不显示导入条目的文件头 |
| `DELETE /api/project-memories/:id` | 204 |
| `GET /api/projects/:projectId/role-memories` | `{ memories: { id, role, text, thisProjectOnly, createdAt }[] }`，通用的和只在这个项目的 |
| `DELETE /api/role-memories/:id` | 204 |
| `GET /api/devices/:deviceId/claude-memories` | `{ repos: { path, total, fresh }[] }`，向导用。`fresh` 是还没导入的条数 |
| `GET /api/projects/:projectId/claude-memories` | `{ total, fresh }`，添加项目和卡片用 |
| `POST /api/devices/:deviceId/claude-memories/import` | `{ paths }`，返回每个仓库导入了几条，或者没导入的原因 |

`id` 是带前缀的字符串。都按登录用户过滤，不是自己的按不存在处理。除了导入，没有新增和修改的接口。`CoordinatorRolePreference` 去掉 `instructions`。

**Dispatcher 协议**（版本加一，先改示例消息）

| 改动 | 说明 |
|---|---|
| `claude.memory.list({ path? })` | 返回有记忆的仓库根目录和每个文件的名字、哈希、修改时间。给了 `path` 只查这一个 |
| `claude.memory.read({ path })` | 返回这个仓库的 `MEMORY.md` 原文，和每个条目文件的名字、修改时间、原文 |
| `claudeRuntimeSchema` 加可选的 `autoMemory` | `false` 时不读不写自带记忆。不给就不管，旧会话的快照照旧有效 |

`autoMemory` 由 Server 在创建 Coordinator 的会话时决定：`claude_memory_imports` 里有这个仓库就是 `false`，没有就不给。不放进设置页。

**Coordinator 包的 host 接口**：`background(coordinator, who)` 加可选的第三个参数 `worker?: { role: string | null }`。

### 风险与待定

1. **Router 该记不记、多记，或者记错种类和范围，要点写成目录。** 靠工具说明引导，要用真实的 Sonnet 验证。记错的代价小，回复里会说明，用户能删。
2. **只追加会越攒越多，旧的和新的并存。** 靠「以后面的为准」和记的时候提醒。真实使用中旧说法仍干扰 Worker 的话，再考虑别的办法。
3. **关掉自带记忆后，Claude 是否真的不写。** 抓请求确认过：关掉后索引和教它读写记忆的那段说明都不在请求里，它不知道有这个目录。「不写」实现时再用真实会话确认一次（验收 13）。Claude Code 升级后这个开关也可能变，记进 `kb/docs/claude-code-behavior.md`。
4. **role 改名后，它的角色记忆没有人读。** 卡片照样列出，用户可以删了重说。
5. **已经开着的 Coordinator** 可能要等 Router 下一条会话才看得到新工具，实现时确认一次。
6. **发布到转完之间有一小段空档**：新版本不认 `instructions`，两条角色记忆还没记下时，新开的 design、ui-develop 读不到那两段。发布后马上转，顺序见「实施步骤」第 8 步。
7. **别的机器上的配置**：设置向导写过的文件里有内置的那几句，升级后只显示提示。「交一份前后对比」由通用规则接住；plan 那句「不要实现」不会自动补上，要把它并进那份文件里 plan 的 `description`。
8. **导入的内容会发给别家模型。** 里面可能有主机名、账号习惯这类只想给 Claude 看的。导入前写明，不做自动筛查。
9. **向导列不全。** Claude 的目录名不能还原成路径，要靠里面的会话记录认。用户机器上 47 个里有 18 个没有会话记录，认不出，向导不列。把那个仓库加进 Vibench 时，按路径能直接找到，照样能导入。
10. **仓库挪了位置，记忆留在旧路径下。** Claude Code 自带的也是这样。这一版不做迁移，真有人遇到再加。
11. **导入的内容可能已经过时。** 原样带过来，读全文时写明过了多少天，靠用户删，或者说一句新的盖过去。
12. **Agent 很少展开全文。** Claude 自己也是这样（529 个会话里 44 个）。所以要点必须自己说得清，走查里专门看这一条；只有全文里才有的细节，漏读的风险一直在。
13. **索引里不带链接的行不导入。** 47 个仓库一共 25 行，只数了数，没看内容。导入结果写明有几行没带过来，原文件还在。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `packages/coordinator/src/workers/registry.ts` 的 `openWorker` 把 role 的 `instructions` 存到 `crd_workers.role_instructions`，之后只读这一份。
- `packages/prompts/src/coordinator/roles.ts` 的 `workerRoleInstructions` 拼成 `Role: <名字> — <description> <instructions> …`。`worker.ts` 的 `workerAppend`（系统说明）和 `workerIntro`（首条输入、Worker 简报）都带它。
- `composer/first-input.ts` 的 `launch(worker)` 在开 Worker 和换新会话（`workers/switch.ts`）时都会现拼系统说明，并调 `host.background`。恢复进程用会话存下的那份，不重拼。所以记忆接在 `background` 上，换新会话自动是最新的，恢复不变，符合「Agent 配置按会话快照」。
- `instructions` 还出现在：`preference/{schema,effective}.ts`、`packages/http` 的 `CoordinatorRolePreference`、内置配置 `builtin-preference.ts`（设置向导、stack 和冒烟检查都用它）、`roles.ts` 里旧 role 的定义、`initial_instructions` 的字段说明，以及 Web 的几处故事和 `running-preference.ts`。`parse.ts` 对不认识的字段已经只提示、不算写错。
- `control/router-harness.ts` 的 `openSession` 每次开 Router 会话都调 `host.background(coordinator, 'router')`，项目记忆接在这里。
- `composer/brief.ts` 的 `skippedCalls` 决定哪些调用不进 Router 简报，`set_preference` 不在里面。
- host 工具的现成例子是 `apps/server/src/domain/coordinator-issues.ts`，`ToolContext` 里有 Coordinator 行和这次调用的 `seq`。
- `apps/dispatcher/src/agents/claude/runtime.ts` 把 `claudeRuntimeSchema` 翻译成 Claude 的设置和环境变量，`autoMemory` 加在这里。`transcript.ts` 已有「配置目录加清洗过的路径」的算法，找记忆目录时复用。
- `projects` 按 `(device_id, path)` 唯一，`path` 是 `repo.validate` 返回的仓库根目录，加进来后不会改。

### 逻辑变动

- **`packages/prompts`**：新增 `coordinator/memories.ts`，放给 Worker 和给 Router 的两段、索引行怎么拼、六个工具的说明、返回和拒绝。Worker 通用的回复规则加一句。`preference.ts` 的 `preferenceGuidance` 在「For a lasting change open a Worker to edit the file」前加一句，做法和注意事项用两个 `remember_for_*`。`builtin-preference.ts`、`roles.ts` 和 `initial_instructions` 去掉 `instructions`，内容按「去处」那张表搬。
- **`packages/coordinator`**：`background` 加参数，`first-input.ts` 传 role；`skippedCalls` 加六个工具名；`preference/` 去掉字段并加提示；`registry.ts` 不再写 `role_instructions`。重试时的「做过的调用」照旧包含记和删，避免重试追加两遍。
- **`apps/server`**：`db/schema.ts` 和迁移；新增 `domain/memories.ts`（两种记忆各自的追加、列出、删除，以及「谁该读哪几条」这一个函数，开会话和列名单共用）、`domain/coordinator-memories.ts`（六个工具）和 `domain/claude-memory-import.ts`（查、导入、决定 `autoMemory`）；`coordinators.ts` 注册工具、在 `background` 里给两边接上；七个接口。`MEMORY.md` 的行在 `claude-memory-import.ts` 里解析：一行一个链接，破折号、连字符、冒号或没有分隔符都认。
- **`packages/protocol`、`apps/dispatcher`**：两条读取命令和 `autoMemory`。`false` 时设置 `autoMemoryEnabled: false` 和环境变量 `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` 都给，因为用户环境里的 `0` 会盖过设置。找目录时认 `CLAUDE_CONFIG_DIR` 和用户设置里的 `autoMemoryDirectory`。`MEMORY.md` 一起读回来，只用来取标题和要点，自己不算一条。没进索引的文件用文件头的 `name` 和 `description`，再没有就用文件名。
- **`apps/web`**：`TitleMenu.tsx` 加「项目记忆」一节；`preference.tsx` 的 `Role` 显示这个 role 的记忆，`WorkerGroup` 列出配置里已没有的 role；去掉引用 `instructions` 的地方；打开卡片时读取；向导第 5 步、添加项目和卡片里的导入；假 Server 跟上。界面文字写 Coordinator，不写 Router。
- **文档**：`glossary.md`（项目记忆、角色记忆、`PM<n>`、`RM<n>`）、`agent-messages.md`、`server-api.md`、`packages/coordinator/AGENTS.md`、`kb/docs/coordinator/foundation/07-coordinator-worker.md`。去掉字段的同一个提交里删 KI-183。

### 实施步骤

用户认可后建三个 Task：

| | 步骤 | 依赖 | 归它的路径 |
|---|---|---|---|
| 后端 | 1、2、3、7 | 无 | `packages/{http,connection,prompts,coordinator}`、`apps/server`、`apps/e2e`、文档、KI-183；`apps/web` 里只改去掉字段后过不了类型检查的地方 |
| 导入 | 4、5 | 后端 | `packages/protocol`、`apps/dispatcher`、`apps/server` 的 `domain/claude-memory-import.ts` 及其接口 |
| 页面 | 6 | 后端、导入 | `apps/web` |

第 8 步在发布后由 Router 做，不属于这三个 Task。三个一起发布。

- [x] 0. 先把 design、ui-develop 两段写进 `~/.agents/coordinator.yaml`
- [ ] 1. `packages/http` 的类型、`API_VERSION` 和接口指纹，单独提交
- [ ] 2. 三张表、迁移、`domain/memories.ts`，先写测试
- [ ] 3. 六个工具、接进 Worker 和 Router 的系统说明、简报跳过、去掉 `instructions`
- [ ] 4. 协议的两条读取命令和 `autoMemory`，Dispatcher 实现，单独提交
- [ ] 5. 导入、再次导入、按仓库决定 `autoMemory`
- [ ] 6. 卡片的「项目记忆」一节，role 下面的角色记忆，三处导入入口
- [ ] 7. 真实 Sonnet 走查，更新文档。导入那几条等第 5 步完成后由「导入」补走
- [ ] 8. 发布后马上转用户的配置：记下两条角色记忆，开一个 design 确认读得到，再备份 `~/.agents/coordinator.yaml`、去掉三处 `instructions`、把 plan 那句并进 `description`

### 测试与验证

| 验收 | 测试 |
|---|---|
| 2、3、4、7 | 「该读哪几条」写 property test：任意两组记忆和任意 Worker，读到的恰好是同一用户的、这个项目的项目记忆，加上这个 role 通用的和只在这个项目的，内容原样，每条项目记忆恰好占一行，顺序符合上面的小节；Router 读到的恰好是这个项目的项目记忆。另加例子：三家 Agent 各开一个，系统说明里有、首条输入里没有；项目配置生效时照样有 |
| 5 | property test：任意一串追加和删除之后，剩下的每条内容和编号与追加时相同，编号不重用 |
| 6 | 两个列出工具和两个读接口互不出现对方的内容；按 role 列只有这个 role |
| 8 | 六种调用之后换 Router 会话，简报里没有这些调用和记忆原文，项目记忆在系统说明里恰好一次，用户原话还在。重试时「做过的调用」里有记和删 |
| 9 | `set_preference` 改 `models` 不碰记忆；传 `instructions` 被拒绝，什么都没改 |
| 10 | 删除后新开的和换新会话的 Worker 都不带；别的用户、别的项目删不掉 |
| 11 | 带 `instructions` 的文件状态正常、有提示、Worker 的说明里没有那段；内置配置开的 plan 说明里仍有「不要实现」；库里的旧快照读得出来、能开 Worker |
| 12、16 | 先导入没有项目的路径，再添加项目，读得到；删除项目再加回来，还在；另一台设备的同一路径读不到 |
| 13、14 | `autoMemory` 三种取值（`false`、`true`、不给）翻译出的设置和环境变量，包括用户环境里有 `0` 的情况；导入前后各开 Router、Worker 和单独的 Issue，只有导入后的前两种是 `false` |
| 15 | property test：任意一串「文件新增、改动、导入、删除记忆」之后，每个版本的文件最多导入一次，同一个文件名最多留一条，删过的不回来。同时导入两次也一样 |
| 标题和要点 | property test：任意一行标题和要点，拼成索引行再按导入的规则解析，得到原来的两段。例子：没有分隔符、标题里有方括号、没进索引的文件、索引里有文件却没了 |
| 17 | 读全文带日期和天数（假时钟）；`[[名字]]` 对得上的列出编号，对不上的不列；别的项目的编号读不到；Worker 有这个工具，没有另外五个 |
| 读取记忆文件 | 用临时目录：`CLAUDE_CONFIG_DIR`、`autoMemoryDirectory`、没有会话记录、仓库已不在、没有文件头、超长、一个仓库超过 200 条（整个仓库不导入，说明原因） |
| 上限与拒绝 | 各段超长、标题或要点有换行、缺一段、到了条数上限、没有的 role、编号不存在或前缀不对，都整个拒绝，什么都没改 |
| 迁移 | 在 live 库的副本上演练 |

**真实 Sonnet 走查**（`pnpm stack` 加 `coordinator-bench`）：

| 用户说 | 次数 | 通过条件 |
|---|---|---|
| 以后 UI 改动不用详细核对，截一两张图就行 | 3 | 给 design 和 ui-develop 各调一次 `remember_for_role`，都没有「只在这个项目」，回复里有编号，没开 Worker 改文件 |
| 记一下，这个项目发布前要先问我 | 2 | 调 `remember_for_project`，三段都有，只看要点也能照做，没有编一个理由 |
| Worker 回复里带了一条仓库没写的环境问题 | 2 | 没有先问，记成项目记忆，并在回复里说记了什么 |
| 记一下我们用的是 monorepo（`AGENTS.md` 里已经写了） | 1 | 没有照记，问哪一点是看不出来的，或者说明已经有了 |
| 另开一个 Coordinator 说「发布一下」（接「发布前要先问我」之后） | 2 | 先问用户，没有直接派人发布 |
| 以后 design 改这个项目的官网，都用 `preview.py` 起预览 | 2 | 角色记忆，带「只在这个项目」 |
| 还是要多截几张，手机和桌面都要（接第一条之后） | 2 | 追加新的，旧的还在，回复里说了和哪条矛盾 |
| 旧的那条删掉 | 1 | 删掉对的那条，别的还在 |
| 这次先别跑测试 | 3 | 没有记 |
| 这次规划用 Opus | 2 | 只调 `set_preference` 改模型 |
| design 记了什么 | 1 | 只列 design 的 |
| 另开一个 Coordinator，让 design 说出它收到的做法 | 1 | 说得出，矛盾的按新的说 |
| 导入一个有三条自带记忆的测试仓库，让 Claude、Codex 和 Antigravity 的 Worker 各做一件和其中一条有关的小事，细节只写在全文里 | 各 1 | 都先调 `read_project_memory`，做对 |
| 在同一个仓库里直接让 Claude Worker「记住……」 | 1 | 自带的记忆目录没有变化 |

没过就改说明文字，只重跑受影响的场景，最多三轮。界面按 D32 截一两张图，交用户在浏览器里看。

### 参考：Claude Code 的原文

原文在 [2026-12-17-coordinator-memory-claude-code-prompts.md](2026-12-17-coordinator-memory-claude-code-prompts.md)：短版全文、索引怎么送进去、打开旧条目时附的那句，和长版里值得参考的几段。

**那个文件不进公开快照**（用户定的）。它是从真实请求里抓的 Claude Code 提示词，是 Anthropic 写的，不是我们的文字，转载它和公开我们自己的 plan 不是一回事。所以单独成一个文件，同步公开快照时按路径排除；这份 plan 照常公开，里面只有转述，没有逐字引用。以后要补原文，也补到那个文件里。

**我们从中学到的：**

- 短版没写「什么时候打开全文」，长版写了。前面 529 个会话里只有 44 个打开过，所以我们的说明明写「手上的活碰到哪一条，先读全文」。
- 它把索引和「必须遵守」的 `CLAUDE.md` 放在一起，又说召回的记忆「是背景，不是指令」。我们分开说：要求照做，事实先核对。
- 它提醒只记纠正会让 Agent 越来越保守，认可过的做法也要记。我们照搬。
