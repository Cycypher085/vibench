---
created: 2026-12-17
tags:
  - coordinator
  - overview
  - recap
  - prompts
---

# Overview：用 `/overview` 看所有工作现在各到哪了

> 状态：用户已认可（Q62、Q64、Q65、Q68、Q73），开工。样子由 design 另接，见「给 design 的交代」。Task：T34。

## PRD

### 背景

一个 Coordinator 做上一天，会有几十个 Task 分在好几条线上。用户想看全貌时，只能让 Coordinator 现写：12 月 15 日和 17 日各有一次，用户要求它用树状文本列出所有工作。

17 日那棵树对照当时的记录看，好处和问题都很清楚：

- **有用的是判断**：哪条线卡在谁身上，哪件事一直没开。最值得注意的「文档线还没开」根本没有 Task，左栏里看不到。
- **手写的事实会错**：T2、T5 标成了完成，记录里是已交、还没认可。
- **文本不能用**：编号点不开，写完就过时，手机上放不下。

### 目标

用户发 `/overview`，得到一张卡片：所有工作分成几条线，各到哪了，在等谁，最该注意什么。Task 一个不漏，状态和记录一致。

### 和 Recap、工作报告的界线

| | 回答的问题 | 怎么组织 | 什么时候看 |
|---|---|---|---|
| **Recap** | 我不在时发生了什么 | 一段时间 | 离开一阵回来 |
| **Overview** | 所有工作现在各到哪了，卡在谁身上 | 工作线，从头到现在的全部工作 | 想看全貌、决定下一步做什么 |
| **工作报告**（T33，另有 plan） | 这段工作是怎么一步步做出来的 | 时间线加统计 | 做完之后复盘、对外分享 |

Overview 不讲经过、不做统计、不考虑对外分享。

### 功能与交互

#### 1. 怎么要一张

只在用户要的时候出现，有三个入口，最后都是以用户的名义发出 `/overview`：

- 在输入框里发 `/overview`。打 `/` 时的提示里有它，说明是「看所有工作现在各到哪了、在等谁」。
- 点输入框旁的「Overview」按钮。它没有选项，点了直接发出，不碰输入框里的草稿和附件。
- 点最新一张卡片上的「重新整理」。

`/overview` 后面可以写想侧重看什么，例如 `/overview 重点看分发`。卡片仍然包含全部 Task。

已经有一条 `/overview` 排着或正在处理时，按钮和「重新整理」不能再点。Coordinator 已结束时两者都没有。还没有任何 Task 时也能要，卡片只写还没建 Task 的工作。

不自动生成。以后如果发现用户总在工作全停下时点它，可以再加「只剩等你时自动给一张」，数据结构不用改。

#### 2. 卡片上有什么

从上到下：

1. **最值得注意的一件事**：一两句话。
2. **等你的事**：只有用户能做或能定的，卡住工作最多的排前面。没有就不画这一段。
3. **各条工作线**：名字，一句话说现在到哪了，下面是这条线的 Task。
   - 没做完的 Task 一行一个：编号、标题、状态、负责的 Worker，还有一句在做什么或在等什么。没做完的前置 Task 也标出来。
   - 做完了的收成一行「做完了 N 个」，点开能看。不做了的另收一行，不算进完成数。
   - 还没建 Task 的工作排在 Task 后面，写明「还没建 Task」。
   - 全部做完的线整条收起，只留名字和完成数。

标题栏写明是什么时候写的。Task、Question、Flag、Decision、Artifact 和 Issue 的编号点了打开原记录，出处的时间点了回到 Thread 上那一条，都和 Recap 一样。

#### 3. 谁写什么

| 内容 | 谁来 | 说明 |
|---|---|---|
| 最值得注意的、等你的事、有哪几条线、每条到哪了、Task 归哪条线、没做完的在做什么或等什么、还没建 Task 的工作 | Coordinator | 这些是判断，可能出错，所以尽量带出处。它只写几段文本，由程序解析 |
| Task 的标题、状态、负责的 Worker、依赖、完成数 | 程序按记录填 | Coordinator 改不了 |
| 有没有漏 | 程序检查 | 每个 Task 必须恰好归到一条线，包括已完成和已放弃的。漏了或重复就退回一次，告诉它是哪几个、在哪一行，它只补那几行。补完还有漏的，由程序列在「还没归线」里，不再退回 |

再次使用时，程序把上一张的工作线交给 Coordinator 沿用，有变化才改。次序照上一张，整条做完的工作线留在原处，新的线放最后。

#### 4. 写好之后记录又变了

卡片保留写时的原文。**最新的一张**由程序标出后来的变化，不用 Coordinator 再跑：

- 顶上写「写好后有 3 个 Task 变了，新增 1 个」，旁边是「重新整理」。没有变化就不写这句，「重新整理」仍在。
- 状态变了的那行写出前后两个状态，例如「在做 → 做完了」。状态一律用界面上现有的词：待做、在做、已交、做完了、不做了。
- 说到它的那句判断变灰，表示可能过时。引用的 Question 答了、Flag 关了，引用它的那句同样变灰，并标上它现在的状态，用词和现有的 Question、Flag 一致。
- 新增的 Task 不猜归哪条线，单独列在最后「写好后新增」里。

更早的卡片收成一行（最值得注意的那句和时间），点开是当时的原样，不标变化。

#### 5. 正在写和没写成

- 正在写：显示「正在整理所有工作的进展」。
- 退回补写时仍然显示「正在整理」，补完才画出卡片。它没有补就结束了，按已经写下的画。
- **写得不规整也有卡片**：
  - 有 Task 没归到任何一条线：卡片最后多一段「还没归线」，列出这些 Task，状态等照常由程序填。
  - 完全认不出层级：按它写的原文显示，下面由程序列出全部 Task。
- 没写成只剩一种情况：Coordinator 回复了，却没有写卡片。和 Recap 一样写明，给「再发一次」。

#### 6. 不占新会话的上下文（Recap 一起改）

Coordinator 换会话时，新会话靠一份简报接上之前的工作。**Recap 现在会占简报**：每次留下四条（`/recap`、取材料、写卡片、收尾那句），占掉「最近 30 条」里的 4 条，`/recap` 还被当成用户的原话尽量保留到最后。改成两个命令同一套规则：

| | 内容 |
|---|---|
| **忽略** | 单独一句命令（后面没有别的字，也没带附件）<br>取材料、写卡片、被退回的来回<br>这期间为了写它而做的查阅<br>卡片写成后的那句收尾 |
| **保留** | 用户看完后说的话、答的题、定下的 Decision，和 Coordinator 因此做的事<br>命令后面还写了别的字的整句话：程序分不清那是范围还是新要求<br>同一批里还有别的消息时，那一批的回复<br>没写成时的回复：里面可能有原因 |
| **例外** | 命令还没做完就换会话时，这一次照常交给新会话，否则接不下去 |

忽略的只是生成过程和卡片本身，不是「和它有关的一切」。卡片和记录仍然在 Thread 里，用户照常能看。

新会话要用卡片时按需读取最近一张，不重新生成，简报里也不放提示。比如用户说「第三件先做」，它读出卡片就知道第三件是什么。

### 给 design 的交代

由 design 另立 Task，先出稿，用户看过再做界面。稿子放本目录的 `mockups/`。

**已经定了，不用再设计**：上面的内容、上下顺序、收起规则、三个入口、标变化的规则、所有文案的意思。

**要 design 给出的**：

1. 卡片在桌面中间栏里的样子。它和 Recap 是同一类东西（Thread 里少有的带标题栏的卡），要一眼看出是一家，又能分清是哪一个。
2. 一条工作线怎么画：层级、Task 一行放得下什么、依赖怎么标、「做完了 N 个」怎么点开。
3. 标变化的样子：顶上那句、「在做 → 做完了」、变灰的判断、「写好后新增」。
4. 手机（390 宽）：内容相同，竖着排，不横向滚动。
5. 「Overview」按钮和现有「Recap」按钮怎么并排放。手机上输入框左边很窄，现在只有 Recap 一个，开始打字就收起。
6. 正在写、没写成、收成一行的更早卡片，以及「还没归线」一段和按原文显示的样子。

**要守的**：

- 琥珀色只给等用户的事，和现在一致。
- 变灰的文字仍要看得清，对比度不低于 4.5:1。状态不能只靠颜色区分。
- 用文字说明，不用 ✅ ⏳ 这类符号代替状态名。
- 用两份数据画：这个 Coordinator 12 月 17 日的真实规模（32 个 Task、9 条线），和 111 个 Task 的大规模。第二份检验收起规则够不够用。

### 不做的事

- 不自动生成。
- 不跨 Coordinator，不跨项目，不放在 Deck 上。
- 不能在卡片上改分组、改状态或直接派活。要改就在输入框里说。
- 不做时间线、用量和统计，那是工作报告。
- 不给 Task 加「属于哪条线」的字段。工作线只存在于卡片里。
- 不改 Recap 的内容、样子和选起点的方式，只改它在简报里的去留。

### 验收标准

1. 三个入口都能得到一张卡片，输入框里的草稿不受影响。
2. 每个 Task 在卡片里恰好出现一次。Coordinator 漏写时最多被退回一次，只补漏的几行。补完仍有漏的，出现在「还没归线」里，卡片照常给出。
3. 卡片上的标题、状态、Worker 和依赖与写时的记录一致，Coordinator 写不了这些。
4. 第二次要时，没有变化的工作线沿用原来的名字和归属。
5. 写好后改变一个 Task 的状态、答一个被引用的 Question、新建一个 Task，最新一张不刷新页面就标出这三处变化。更早的卡片不变。
6. 换会话后的简报里没有单独的 `/recap`、`/overview`，也没有它们的过程、卡片和收尾。用户随后说的话和决定都在。
7. 换会话后说「Overview 里第二件先做」，新会话能说出第二件是什么，没有重新生成。
8. 上一条手动消息之后要过 Overview，Recap 的默认起点仍是那条手动消息，卡片里也不把 Overview 当成一件事来回顾。
9. 390 宽的手机上没有横向滚动，所有编号能点开。

## Tech Design

### 方案

沿用 Recap 的做法：用户消息带标记 → 这一批附上说明 → Router 取材料 → Router 调工具写卡片 → Web 从 Thread 的记录画卡片。在此之上多四样：Router 只交几段缩进文本，由程序解析；解析后由程序查漏，并存一份事实快照；Web 拿快照和现状比较；简报排除两个命令。

| 决定 | 理由 | 没选的 |
|---|---|---|
| 判断由 Router 写，事实由程序填（Q64） | live 的 246 个 Task 没有一个填了上级，程序没有分组依据。手写事实又会错 | 全由 Router 写；全由程序生成 |
| 参数是三段纯文本，层级用缩进，由程序解析 | 用户看 A33-2 时的要求。几十上百个 Task 拼成对象数组容易出错，一错就整份重来 | 嵌套 JSON（A33-2 的写法）。YAML：冒号、引号和缩进出错就整份解析失败 |
| 解析从不失败，能认的都认 | 出错重试的体验很差。一行看不懂，最坏是当成普通文字 | 遇到不合格式的行就拒绝 |
| 漏了或重复只退回一次，只补那几行，再不行由程序兜底 | Overview 承诺「全部」，又不能反复重试。Recap 定的是漏写不提示（Q62、Q67 于 Recap 的 plan），不改 | 一直退回到全对；不退回，直接列在底部 |
| 快照只存会变的：状态和 Worker | Task 的标题、正文、依赖创建后不变，页面手里已经有。111 个 Task 约 4 KB | 把整份 Task 存进卡片 |
| 变化由 Web 现算 | 快照和现状都在页面上，不加接口，不叫醒 Router | Server 算好推送 |
| 简报按「哪一批、哪个工具」排除，不改 Thread 的记录 | 记录只写一次；用户仍要看到卡片 | 把记录标成对 Router 隐藏：会连带让按需读取也读不到 |
| 按需读取用 `read` 的新编号 `/overview`、`/recap` | 不多一个工具。Worker 名只能是小写字母、数字和连字符，不会撞名 | 简报里放一行指路：用户要求不占上下文 |
| 代码里叫 `overviewCard` | 现有代码的 `overview` 指整份概况的读取（`CoordinatorOverviewRead`、`overviewRead`） | 直接叫 `overview`：两种意思混在一起 |

### 数据变动

没有新表。两处写进现有记录的内容，一列迁移：

- `user.message` 的内容加 `overview?: true`。判断规则同 `recap`：只给 Router、开头是小写 `/overview` 且紧接空白或结尾。
- `write_overview` 的 `router.call` 内容加 `overview`：解析后的卡片和事实快照。Router 交来的原文照常在 `args` 里。

```ts
/** A piece of the Router's text; refs: the IDs in it that exist, entries (E:n) taken out of the words. */
interface OverviewText { text: string; refs: string[] }

interface OverviewCard {
  highlight: OverviewText | null;
  waiting: (OverviewText & { tasks: number[] })[];
  lines: {
    name: string;
    now: OverviewText | null;
    /** In the order written. No tasks: work without a Task. */
    rows: (OverviewText & { tasks: number[] })[];
  }[];
  /** Tasks in no line, after the one correction. */
  unplaced: number[];
  /** The Router's text as written, when no Task in it could be read. */
  raw?: string;
  /** This call was answered with rows to correct: not drawn while the turn goes on. */
  returned?: true;
  /** Every Task when the card was written. */
  tasks: { n: number; status: TaskStatus; workers: string[] }[];
  /** The status of each Question and Flag the card cites, by its ID. */
  cited: Record<string, string>;
}
```

- `crd_router_sessions` 加 `overview_tools`（布尔，默认否），和 `recap_tools` 同样用途：升级前开的会话没有新工具，第一次收到 `/overview` 时换一次会话。迁移前读 `apps/server/AGENTS.md`「迁移」。

旧数据不用处理。简报的新规则对已有的 Recap 记录立即生效。

### 接口变动

**Router 的工具**（Worker 没有）：

```ts
get_overview_materials({})

write_overview({
  highlight?: string,   // 最值得注意的一件事，一两句话
  waiting?: string,     // 等用户的，一行一件，卡得最多的在前
  lines: string,        // 工作线，用缩进分层
})
```

三个参数都是纯文本，没有对象和数组。这个 Coordinator 的 32 个 Task 写出来是这样：

```
highlight:
文档一直没开，它是最初四条线之一，不依赖任何实测，随时能开工。

waiting:
T30 T16 T14 T17: 定下现场实测什么时候开始，约 25–35 分钟 Q57
T28: 看一遍 Recap 的改动，看完就第二次发布

lines:
落地页与调查页: 站点已上线，第二轮改版在做
  T28: 改好了，等第二次发布
  T32: 十二条建议在改，08:41 那节先画故事里的一天
  T2 T21 T22 T24-T26 T29 T31
onboarding: 向导做完了，后台服务的授权实测没做
  T16: 实测结果决定二期怎么写
  T27: 等 T15 发出 1.0.0
  T1 T11 T23
  向导第 1 步的授权检查：等 T16 的实测结果
分发: 两期做完，离 1.0.0 还差安装脚本和发布命令
  T14: 代码做完，差手机实测
  T12: 等 T16 交接
  T15: 等 T12 和 T14，做完才能开始 T27
  T5 T13
托管站: nightly 双站已上线，差手机上走一遍
  T17: 走完之前不要发布
现场实测: 路线已定，等用户到场
  T30: 把三件实测合成一条路线，约 30 分钟
多 Agent 主会话: 全部合入 master
  T9 T18-T20
开源前准备: 审计和清理做完，源码还没公开
  T3 T4 T6-T8 T10
  公开仓库本身：D6 定了分两步，源码先公开
文档: 一直没开
  README、SECURITY 和给新用户的使用指南
```

**告诉 Router 的写法只有四条**，加上一个短例子，写在工具说明里：

1. 顶格一行是一条工作线：`名字: 现在到哪了`。
2. 缩进一行，以 Task 编号开头，就是把它归到这条线。编号后面可以写一句它在做什么或在等什么。做完了的可以几个写一行，也可以写 `T6-T8`。
3. 缩进一行，不以编号开头，是还没建 Task 的工作。
4. 不写标题和状态，程序会填。

只有**行首**的编号表示归属。写在句子里的 `T15`、`Q57`、`A31-1`、`E:887` 是引用，存在的就能点开，`E:` 的移到句末显示成时间。「等用户」写在 `waiting` 里，用同样的写法：行首的编号是用户不动就走不下去的 Task，卡片会在那一行标出来。

**程序怎么解析**，规则宽到几乎不会失败：

| 遇到 | 怎么处理 |
|---|---|
| 缩进 | 只比较和上面各行谁更深，不要求几个空格。制表符算 4 个空格。整体多缩进、一次缩进很多都不影响。第三层以下的文字并到上一行的说明里，以编号开头的仍归这条线 |
| 空行、代码块的围栏 | 跳过。没有注释语法 |
| 列表符号、`1.`、`[x]`、✅ 这类图标、树状线条（`├─`、`│`） | 去掉，线条算缩进。`#` 加空格开头的算顶格。`#128` 是 Issue，不动 |
| 编号的写法 | `t12`、`T 12`、`T-12`、全角、`Task 12`、`[T12]`、加粗，都算 T12。分隔用空格、逗号、顿号都行 |
| 区间 | `T6-T8`、`T6–8`、`T6~T8`。区间里有哪个单独写在别处，以单独写的为准 |
| 顶格写了 Task 行 | 归到上面那条线 |
| 所有线外面又包了一层总标题 | 去掉这一层 |
| 行首的编号不存在 | 这一行当成普通文字保留，不加链接 |
| 说明里重复了 Task 的标题 | 去掉标题 |
| Task 没写在行首，但在某一条线里出现在一小段的开头（`T3 审计 · T10 清理`） | 只有一条线这样提到它时，归到那条线 |
| 参数给成了字符串数组，多给了字段 | 数组按行拼起来，多的字段不看 |

**顺序**是：解析 → 按上表自动修 → 查漏 → 填事实 → 存下。都在同一次调用里做完，查漏看的是那一刻的全部 Task（含做完了和不做了的）。

| 查到 | 第一次 | 补过一次之后 |
|---|---|---|
| 全部恰好归一条线 | 存下，完成 | 存下，完成 |
| 有漏的 | 存下，同时退回：列出编号、标题和状态 | 存下，漏的放进「还没归线」 |
| 同一个 Task 归了两条线 | 存下，同时退回：写明是哪两行、哪两条线 | 取先出现的那条线 |
| 一个 Task 都没认出来，而现在有 Task | 存下，同时退回：附上短例子 | 按原文显示，全部 Task 放进「还没归线」 |
| `lines` 是空的，或这一批没有 `/overview` | 拒绝，不存 | 拒绝，不存 |

退回的文字这样写（发给 Router 的是英文，这里只示意）：

> 已存下。还有两处要补，再调用一次 `write_overview`，`lines` 只写这几行，别的不用重写：
> - 没有归到任何一条线：T19「多 Agent 主会话二期：Codex」，T31「落地页 Recap 段文案定稿」
> - T9 归了两条线：第 4 行「分发」和第 21 行「多 Agent 主会话」。写上该留的那条
>
> 第 12 行的 T99 不存在，已当成普通文字，不用改。

- **补写**：第二次调用不给 `highlight` 时，把这几行并进刚才那份：线的名字对得上就加进去，新名字就新开一条，点到的 Task 移到新写的位置。给了 `highlight` 就当成重写整份。
- **一批最多退回一次。** 第二次之后的调用只回「已存下」，Router 没有理由再试。
- 没有先取材料也不拒绝，免得白写一份。漏了什么，查漏会告诉它。
- 写完没补会话就丢了，已经存下的那份仍能画出卡片。

返回的 `links` 只含引用的编号，不含各条线里的全部 Task。

**140 个 Task 时有多大**：做完了的只写编号，所以输出随没做完的数量增长，不随总数增长。live 上最大的 Coordinator 是「Coordinator 机制优化」，现在有 111 个 Task，全部已经做完或放弃。

| 规模 | `lines` 的长度 | 约合 token |
|---|---|---|
| 32 个（上面的例子） | 550 字符 | 400 |
| 111 个，16 个没做完 | 1800 字符 | 1300 |
| 140 个，20 个没做完 | 2200 字符 | 1500 |
| 140 个，56 个没做完 | 3700 字符 | 2600 |
| 300 个，42 个没做完 | 3900 字符 | 2500 |

除第一行外，都是按每条说明 30–40 字拼出来的样本。token 用 OpenAI 的分词估算，Claude 会有出入。12 月 17 日手写的那棵树，32 个 Task 就用了约 2500 字符，所以 140 个 Task 的一次输出和它差不多，不会撑爆回合。补写只有几行。

读进去的材料更大：111 个 Task 的编号、状态和标题约 4500 字符，140 个约 5700，加上进度、Question 和 Decision，由 20000 字符的上限管住。

**`read`**：`id` 另收 `/overview` 和 `/recap`，返回最近一张写成的卡片：写于何时、按卡片上的次序编号的各项内容，以及 Overview 的 Task 写时和现在的状态。没有就照常回 `not_found`。只给 Router。`read` 的工具说明加一句：这两种卡片不在新会话的简报里，用户提到时用它读。

**HTTP**（`packages/http`，`API_VERSION` 加一，号以开工时为准，现在是 138）：

- `user.message` 的 `overview?: true`，`router.call` 的 `overview?: CoordinatorOverviewCard`。
- 类型 `CoordinatorOverviewCard`，即上面的 `OverviewCard`。`write_overview` 的参数只有文本，不单列类型。
- 概况的 `status` 一份里加 `overviewCard: { previous: { seq, at } | null }`，和 `recap.previous` 同样用途：页面只读到历史时，知道后面还有没有更新的一张。
- `CoordinatorSessionSwitchReason` 那一处的 `'recap'` 旁加 `'overview'`。

**包的入口**：`Coordinators` 加 `overviewCard(id)`，返回上面的 `previous`。

### 风险与待定

- **判断仍可能错。** 程序只保证不漏、状态对。提示词要求说得出来历的写上编号，说不准就写现状，不猜。改成文本之后，没写出处不再拒绝。
- **格式是否够宽容。** 用一次性脚本试过（`tmp/2026-12-17-overview-command/parse-probe.mjs`，不是实现）：那棵手写的 ASCII 树一字不改，32 个 Task 全部归对，其中 7 个靠「出现在一小段的开头」认出。例子改成 5000 种走样的写法（缩进、符号、编号写法、空行、围栏），归属全部不变。真实的模型还会写出什么没有试过，走查时要留下原文，加进测试。
- **自动归线可能归错。** 「出现在一小段的开头」是推断，只在没有别处写到时用。归错了，用户说一句就能改。
- **要补的次数。** 材料把还没归线的 Task 单独列一组。走查时记录，十次里超过三次要补就先改材料和说明。
- **灰掉偏宽。** 一句判断引用了几样东西，其中一样变了就变灰，哪怕结论还成立。宁可多灰，不做推断。
- **判断依赖等用户的记录。** 等用户动手的事现在记成阻塞的 Flag（`2026-12-17-user-action-flag.md`，e12a31d5 已合入），「等你的事」以 `open` 的 Question 和阻塞的 Flag 为底。没记下来的仍要靠 Router 从回复里找。
- **换会话。** 已经开着的 Coordinator 第一次用 `/overview` 会多换一次会话，和 Recap 上线时一样。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- **标记**：`packages/coordinator/src/commands.ts` 的 `say` 给 `/recap` 打 `recap: true`。
- **附文**：`src/composer/batch.ts` 的 `composeBatch` 在原话后接 `recapInstructions`。Thread、简报和 `read` 只有原话。
- **工具**：`src/tools/recap-tools.ts`，取数在 `src/components/recap.ts`，文字在 `packages/prompts/src/coordinator/recap.ts`。`src/tools/table.ts` 把 `ToolOutput.recap` 存进调用内容。被拒绝的调用只存参数和原因，没有 `recap` 标记。
- **换会话载入工具**：`src/control/delivery.ts` 开尝试之前看 `recapTools`，`src/store.ts` 开新会话时置真。
- **回合结束**：`delivery.ts` 用 `write_recap` 的 `headline` 当通知文字，这样的回复不更新 `settledReply`。
- **简报**：`src/composer/brief.ts` 的 `routerBrief` 经 `forRouter` 过滤，`skippedCalls` 里没有 Recap 的两个工具。最近 `briefRecentEntries`（30）条写全文，用户的话最后才删。简报只含当前 batch 之前的记录，当前 batch 的原文和做过的调用由 `attempt.ts` 另给，所以「没做完就换会话」不受过滤影响。advisor 和其他 Worker 的简报不含 Thread，不用改。
- **Web**：`lib/coordinator-thread.ts` 的 `blockRecap` 认卡片，`lib/coordinator-recap.ts` 放规则，`RecapCard.tsx`、`RecapStart.tsx`、`recap.css` 画，`lib/coordinator-mention.ts` 的 `COMMANDS` 是 `/` 提示。
- **引导**：`apps/server/src/domain/setup-guide/first-run.ts` 的 `SAID` 列出代替回复的工具。

### 逻辑变动

**`packages/prompts`**

- 新增 `src/coordinator/overview-card.ts`：工具说明、附文、材料、退回的文字、`read` 返回的文字。附文要点：
  - 先取材料，行里说不清的再按编号 `read`。
  - 沿用上次的线，只在工作确实变了时改名、合并或拆开。新线按用户会怎么称呼这件事来分，不按 Worker 分。
  - 状态和标题由程序填，不要写。认为记录错了，也不要为了这个请求去改。
  - 对照目标和用户最初的要求，找出还没建 Task 的工作。
  - 「等用户」只放只有用户能做或能定的，引用对应的 Question 或 Flag。
  - 不因为这个请求开工或改动工作。写完用一句话结束。
- 材料依次是：目标和 Status、用户的第一条消息、上次的工作线和没建 Task 的工作、还没归线的 Task、没做完的 Task（状态、依赖、Worker、最近一条进度）、已完成和已放弃的 Task（编号、标题）、`open` 的 Question 和 Flag、Decision 的一行摘要、在工作的 Worker。总长上限 20000 字符，超过时先缩短已完成的，再缩短 Decision，编号一个不丢，做法同 `recapMaterials`。
- `read` 的说明加一句。按 `kb/docs/agent-messages.md` 更新登记。

**`packages/coordinator`**

- `commands.ts`：打 `overview` 标记。
- 新增 `src/tools/overview-tools.ts`、`src/components/overview-card.ts`。解析、查漏、合并补写各是一个纯函数，放 `src/components/overview-text.ts`：`parse(text, 全部 Task)` 给出各条线和每行的行号，`check` 给出漏的、重复的、不存在的，`merge` 把补的几行并进上一份。找编号沿用 `components/artifacts.ts`、`entry-id.ts` 现有的规则。
- `tools/table.ts`、`types.ts`：`ToolOutput.overview` 和卡片类型。第二次调用从这一批上一次成功的 `write_overview` 的 `overview` 接着合并。
- `composer/batch.ts`：接附文。
- `control/delivery.ts`、`store.ts`、`schema.ts`：`overviewTools`。`/recap` 和 `/overview` 同一批都缺工具时只换一次。通知文字取 `highlight`，没写就取回复，其余和 Recap 一样。
- `components/recap.ts`：`manual`、`recapChoices` 排除 `/overview`；`touched` 排除 `write_overview` 的调用；Recap 的材料不列 `/overview` 这句话和它单独一批的收尾。
- `board.ts` 或 `tools/router-tools.ts`：`read` 的两个新编号。
- `composer/brief.ts`：在 `forRouter` 之后、数「最近 30 条」和省略条数之前，去掉命令的痕迹。规则写成一个纯函数，输入是这些记录，输出是要去掉的 `seq`：
  - 命令消息：有标记，去掉首尾空白后恰好是命令本身，没有附件。
  - 四个工具的 `router.call`，按工具名认，成功和被拒绝的都算。
  - 一批的输入只有单独的命令时，这一批的内置工具调用。
  - 同样的一批，每个命令都写成了卡片，也没有调用别的有副作用的工具时，它的 `router.turn_end`。

**`packages/http`、`packages/connection`、`apps/server`**

- 类型、`API_VERSION`、`src/http/api-contract.ts`、指纹（`pnpm api:contract --record --base HEAD`）。
- `domain/coordinator-views.ts` 带上 `overviewCard`。`first-run.ts` 的 `SAID` 加 `write_overview`。`crd_router_sessions` 的迁移。

**`apps/web`**（样子以 design 的稿子为准）

- 新增 `lib/coordinator-overview-card.ts`：把 `overview` 和 Task 现状合成要画的内容，算出变化、变灰的句子和新增的 Task。纯函数。解析只在 Server 做，Web 不读 `args` 里的原文。最后一次写入带 `returned` 而回合还在进行时，仍算「正在写」。
- 新增 `OverviewCard.tsx`、`overview-card.css`。卡片的状态（正在写、写好、没写成）、只展开最新一张、跳到出处这些和 Recap 共用，从 `coordinator-recap.ts` 和 `RecapCard.tsx` 抽出共用部分，不复制。Recap 和 Overview 各有自己的「最新一张」。
- `lib/coordinator-thread.ts`：认 Overview 的卡片，成功的两个工具不再是工具行。换会话那行写明原因。
- `lib/coordinator-mention.ts`：`COMMANDS` 加一项。`ThreadColumn.tsx`：按钮、发出后跟到末尾。
- Storybook 的假数据和 `apps/web/src/storybook/coordinator/build.ts`。

### 实施步骤

一到三步可以先做，不等 design。第一步和后面无关，可以单独合并发布。

- [x] **1. Recap 不再占简报**（T39）：`brief.ts` 的过滤函数、`read` 的 `/recap`。函数按命令名列表写，第二步只加一项。
- [x] **2. `/overview` 的机制**（T40）：提示词、标记、两个工具、文本解析、查漏和补写、快照、`read` 的 `/overview`、简报、对 Recap 的影响、换会话、通知。
- [x] **3. 接口**（T40）：`packages/http`、`API_VERSION`、Server 输出、迁移。根目录和 `packages/http` 的改动单独提交。
- [ ] **4. design 出稿**（T38）：按「给 design 的交代」，用户认可后放进 `mockups/`。
- [ ] **5. 界面**（T41，等 T38 和 T40）：卡片、标变化、三个入口、手机、故事。
- [ ] **6. 文档**：`kb/docs/glossary.md`（Overview，以及和代码里「概况」的区别）、`agent-messages.md`、`server-api.md`、`coordinator/ui/02-work.md`、`coordinator/foundation/08-thread.md` 和 `11-main-loop.md`、`packages/coordinator/AGENTS.md`、`verification-steps.md`、`storybook.md`。跟着各自那一步的代码一起提交。

共用路径：第 1、2 步都改 `packages/coordinator/src/composer/brief.ts` 和 `components/recap.ts`，由同一个人先后做。第 5 步独占 `apps/web`。工作报告（`../2026-12-17-work-report/index.md`）也要改 `packages/http`、版本号、迁移和 `apps/web` 的公共部分，排在这边的第 3、5 步之后。

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 2、3 | **解析的例子**：上面解析表的每一行各一个，加上那棵真实的树（脱敏后放进 `test/fixtures/`）<br>**解析的 property test**（固定种子）：任意分法写成文本，再随机走样，归属不变；任意字符串都不抛错；任意输入的结果里，每个 Task 恰好在一条线或「还没归线」里出现一次<br>**查漏的 property test**：报出的编号正好是漏的和重复的那些，行号对得上原文<br>**工具测试**：漏一个、重复一个、一个都认不出，各走一遍「退回 → 只补几行 → 完成」和「补了仍不对 → 兜底」；一批里第二次起不再退回；快照等于当时的记录 |
| 4 | 工具测试：第二次的材料含上一张的线；上次之后新建的 Task 列在「还没归线」 |
| 5 | Web 的合成函数：状态变化、Question 和 Flag 了结、新增 Task、没有变化、更早的卡片各一例 |
| 6 | 过滤函数的例子逐条对应 PRD 第 6 节的表，含被拒绝的调用、命令后面有字、同批有别的消息、没写成、带附件。property test：任意记录序列，去掉的只会是命令痕迹，用户的其他话和答复一句不少。`brief.test.ts` 加「30 条名额不被占」。重试测试：写卡片前会话丢了，新会话仍收到这一批和说明 |
| 7 | 工具测试：`read` 两个编号返回最近一张，没有时 `not_found`，Worker 用时同样 `not_found` |
| 8 | `recap.test.ts` 加 `/overview` 夹在中间的例子 |
| 1、9 | 核心页面故事，桌面和 390 宽各一组：按钮、`/` 提示、卡片的各种样子 |

修简报时先写出失败的测试：现在的简报里有 `/recap` 的四条。

**真实环境走查**（`pnpm stack`，Sonnet，写进 `verification-steps.md`）：

1. 建一个约 20 个 Task、三四条线、有一件没建 Task 的工作的 Coordinator，要一张 Overview。保存 Router 交来的原文，记录要不要补、耗时，核对每条判断的出处。
   再用一个 140 个 Task 的 Coordinator 要三次，记录输出长度、要不要补、有没有「还没归线」。
2. 改变几个 Task 后点「重新整理」，看工作线是否沿用。
3. 换 Coordinator 会话，读新会话收到的简报，核对第 6 条。再说「Overview 里第二件先做」。
4. 全程没有因为 `/overview` 开 Worker、建 Task 或给 Worker 发消息。

收尾按根 `AGENTS.md`「测试」：`pnpm test:remote unit --changed`、`pnpm test:remote stories`、`pnpm typecheck`。
