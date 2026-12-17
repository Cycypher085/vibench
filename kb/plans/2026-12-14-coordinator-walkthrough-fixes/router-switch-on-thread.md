---
created: 2026-12-14
tags:
  - coordinator
  - thread
  - router
---

# Thread 上的换会话

[走查修复总 plan](index.md) 的第 2 期。两件事：A1 只改 Web 的排序规则，先做先提交；A2 往 Thread 写一种新记录，跨 Coordinator 包、HTTP 契约、Server 和 Web，接口版本加一。

## PRD

### 背景

用户可以在标题菜单里点「换一条 Router 会话」，让 Router 下一批话在一条新会话里处理。2026-12-14 的走查里这件事有两处不对：

- **换了以后，那一行画错了位置（A1）**。Thread 上「Router 换了一条会话（第 2 条）· 你要求的」画在 Router 那一批回复的下面，看起来像是旧会话回的话、之后才换。实际这批话是新会话做的，行为没错，只是画的位置错。
- **换之前，页面上看不出要求还在不在（A2）**。点完之后只有菜单里按钮下面一行「已记下，下一批话会送进新会话。」，关掉菜单，Thread 上什么都没有。手机上菜单是单独一层，更明显。

### 目标

从「你要求换」到「真的换了」，两步都在 Thread 上，顺序和实际发生的一致。

### 功能与交互

**1. 「Router 换了一条会话」画在它带来的那一批回复的上面**

- 换会话是在一批话交给 Router 的那一刻发生的。这一行画在这一批（Router 的这一个回合：收到的话、做的事、回复）的上面，紧挨着它。
- 以前的 Thread 里画错的那些，改完也跟着变对，不用动数据。
- 同一批换了不止一次（连着两次「换一条会话再试」，都还没有输出）：几行按先后都画在这一批上面。
- 一种例外保持现状：一批话重试到一半才换会话，而且换之前这一批已经有了输出。这一批是一整块，插不进中间，这一行画在这一块的下面。
- Worker 换会话的那一行不变。

**2. 点「换一条 Router 会话」之后，Thread 末尾出现一行**

| 点的时候 Router 的情况 | 菜单里的回答（现有） | Thread 上 |
|---|---|---|
| 已经有会话，不是停在一批没处理完的话上 | 已记下，下一批话会送进新会话。 | 末尾多一行「你要求换一条 Router 会话 · 下一批话生效」 |
| 停在一批没处理完的话上 | 当场换一条会话重试 | 不多这一行；直接出现「Router 换了一条会话（第 N 条）· 你要求的」（现有行为） |
| 还没开过会话 | 第一条会话本来就是新的 | 什么都不多 |
| 已经要求过、还没生效（按钮不可点） | — | 不重复多一行 |

- 真的换了之后，这一行里「· 下一批话生效」这半句消失，只留「你要求换一条 Router 会话」；它下面、那一批回复的上面，是「Router 换了一条会话（第 N 条）· 你要求的」。
- 这一行是 Thread 里的一条记录：刷新还在，别的浏览器、手机和电脑都看得到，跟着 Thread 滚动，和别的系统行是同一种样子。
- Coordinator 结束以后，这一行不带「· 下一批话生效」。
- 往上翻着更早的记录、手上的 Thread 没读到末尾时，看到的这一行也不带「· 下一批话生效」：那可能是以前的一次要求，早就生效了。
- 菜单里按钮下面的说明和按钮的不可点状态照旧。

**3. 这一行只给人看**

- 不发给 Router，它自己不算等着 Router 处理的话，不会让 Router 开始一个回合。
- 有一种情形点了以后 Router 会马上动，那是「要求换会话」原有的规则，不是这一行引起的：Router 的会话正在做它自己的回合（不是在处理一批话；只有 `in-project` 方式的 Router 会这样），又有话等着送给它。这时等着的那一批会送进新会话，Thread 上紧接着就是「Router 换了一条会话」和新的一批。
- 新会话开头的简报里不带它。
- Router 和 advisor 自己用工具翻 Thread 时能读到它（一句英文），和「Router 换了一条会话」一样。不另外隐藏。
- 不发推送，不算「等你处理」。

### 不做的事

- advisor 的换会话要求不写这种记录（它的会话头部已经有常驻说明）。
- 不改「换一条 Router 会话」什么时候生效的规则，不改菜单。
- 不把「只给用户看」的记录对 Agent 的工具隐藏，现有的几种也不动。
- 不改 Server 让「取走一批」和「记换会话」两个时间相等：管不了已有的数据。

### 验收标准

1. 用户要求换会话后说一句话：Thread 上依次是「你要求换一条 Router 会话」、「Router 换了一条会话（第 2 条）· 你要求的」、Router 这一批的回复。
2. 拿 live 上那一次的真实时间（见「测试与验证」）画出来，换会话那一行在那一批的上面。
3. Router 空闲时点「换一条 Router 会话」，关掉菜单：Thread 末尾是「你要求换一条 Router 会话 · 下一批话生效」。刷新后还在。
4. Router 正在处理一批话时点：这一行出现在 Thread 末尾（这一批的下面）；这一批在原来的会话里做完，下一批换。
5. 再打开菜单：按钮不可点；Thread 上没有第二行。
6. Router 停在一批话上时点「换一条会话再试」：Thread 上没有「你要求换一条 Router 会话」，只有「Router 换了一条会话」。
7. 还没开过会话时点：Thread 不变。
8. Router 空闲、没有话等着它时点：Router 没有因此开始处理，没有收到推送，首页的「等你处理」数字不变。
9. 新会话的第一条输入（简报）里没有这条记录；Router 用工具读这一条时读到一句英文，不是一段 JSON。
10. 旧版本的页面（接口版本 111）连上新的 Server 时按现有规则停用，不出现认不出的行。
11. 要求还没生效时往上翻到没读到末尾的一页：看到的「你要求换一条 Router 会话」不带「· 下一批话生效」；回到末尾，最后那一行带。
12. 连着两次「换一条会话再试」、都还没有输出：两行「Router 换了一条会话」按先后都在这一批上面。

## Tech Design

### 方案

- **A1：Router 换会话的记录跟着它那一批画，不再靠「时间不晚于取走」判断在块前还是块后**。Thread 的一块画在「取走这一批」的位置，夹在它的输入和输出之间的记录靠时间判断在块前还是块后。Router 换会话的记录是在取走之后才写的，时间一定更晚（真实数据差 14 毫秒），靠时间就排到了块后面。改成：`who` 是 `router` 的 `session_switched`，写的时候它那一批还没有输出的，固定画在这一块的正上方；块自己的位置照旧。
  - 它是哪一批的：Router 换会话只在一批开始一次尝试时写，所以是「当时正在处理的那一批」。用 `seq` 定范围（在这一块最后一条输入之后、第一条输出之前）；有两块都说得通时，取「取走的时间不晚于这条记录」的最后一块。这里用时间的方向是靠得住的：记录写在取走之后，时间不会更早；而且只在有两块可选时才用到，平常的情形只看 `seq`。
  - 为什么不把块挪到换会话记录的后面：重试时才换会话的情形下，取走和换会话之间可能有别的记录（那时写的、和这一批无关），把块往后挪会让那些记录从块下面跑到块上面，已经画出来的东西变了先后。只挪换会话这一条，别的都不动。
  - 被否决的备选：Server 让两个时间相等（管不了旧数据，还是靠毫秒相等）；给读取接口加「这一批取到第几条」的字段（换会话记录在取走之后才写，`seq` 比它大，救不了这一种）。
- **A2 用现有的「只给用户看」这一类记录，加一个成员**。Thread 里 `expects` 为空的系统记录（`session_switched` 的大多数、`coordinator_ended`、`coordinator_reopened`）已经是「不送 Router、不进简报、人看得到」，新记录 `switch_requested` 和它们同类，不新造类型，不加新的隐藏规则。
  - 被否决的备选：页面自己在输入框下面画一行（只改 Web，但和之后的「Router 换了一条会话」不在同一处，用户选了 Thread 末尾）；页面自己在 Thread 末尾画一行、不落数据（和滚动跟随、已读位置、别的设备都对不上）。
- **记录是永久的，「还没生效」是页面按当前状态加的半句**。记录本身只说「你要求换」，页面看 `router.switchRequested` 还是不是真，决定要不要接「· 下一批话生效」（和菜单里「已要求换会话，下一批话生效」是同一个说法）。

### 数据变动

`crd_entries` 多一种内容，不加表、不加列、不用迁移：

```ts
// kind: 'system.event', from: 'system', to: null, expects: null, links: []
{ event: 'switch_requested', who: 'router' }
```

`who` 和 `session_switched` 的同名字段一个意思，这次只会是 `router`。

### 接口变动

- `packages/coordinator/src/types.ts`：加 `SwitchRequestedContent { event: 'switch_requested'; who: string }`。
- `packages/http/src/coordinators.ts`：`SystemEvent` 加一个成员 `{ event: 'switch_requested'; who: string }`。按规则单独提交，提交说明写明原因。
- `packages/connection/src/version.ts`：`API_VERSION` 111 → 112。同时更新 `apps/server/src/http/api-contract.ts`，在根目录运行 `pnpm api:contract --record --base HEAD`。
- `packages/prompts/src/coordinator/`：加一个纯函数给出这条记录读给 Agent 的一句话（和 `sessionSwitchedText` 放在一起）。建议的原文：`The user asked for a new session of the Router; it switches when the next batch is sent.`
- `POST /api/coordinators/:id/router/switch-session` 的响应形状不变。
- 界面文字（`apps/web/src/lib/coordinator-thread.ts` 的 `systemWords`）：
  - 记录本身：「你要求换一条 Router 会话」
  - 还没生效时接：「 · 下一批话生效」

### 风险与待定

实现时先验证，有一条不成立就停下来报告：

- **这条记录自己不该引起任何动作，但写它会多「看一次」**：`expects` 为空的记录不算等着 Router 的话，所以不开始一批、不叫醒 Router、不发推送、不写 `crd_notices`、不重置停滞和空闲的时钟。`session_switched` 和 `coordinator_ended` 是同一种形状，但它们都是在别的动作里顺带写的；单独在空闲时写这种记录是第一次。
  - 要分清的一点：往 Thread 写任何记录都会 `ctx.kick`（过一会儿看一次有没有要送的），而 `switchRouterSession` 的 `next` 分支现在只 `ctx.changed`，不 `kick`。多数时候多看一次什么都不会发生。例外是 `in-project` 的 Router：会话在自己的回合里时，等着的一批被 `delivery.ts` 61–63 行拦着，条件里有「没有要求换会话」；要求一旦记下，这一次 `kick` 就会让等着的那一批马上送进新会话。这符合那段注释写的意图（要求换会话是走出一个不结束的回合的办法），但和现在的时机不同：现在要等下一次别的写入才会再看。实现时对照 `kb/plans/coordinator/clocks-and-recovery.md`「换 session」确认这是要的，写成单元测试；不是的话停下来报告。
- **Deck 和列表的「最后动态」会跟着动**：`GET /api/coordinators` 按最后一条 Thread 记录的时间排，Deck 的未读水位也看它（`apps/server/src/domain/deck/coordinator-reads.ts` 的 `threadSummaries`）。点一次「换一条 Router 会话」，这个 Coordinator 会排到前面，项目在 Deck 上显示有更新。用户知道，接受；`session_switched` 现在也是这样。
- **手机的「上次看到这里」**：自己点出来的这一条不该让分界线画在它前面。已读位置按可见的记录推进（`lib/coordinator-mobile.ts` 的 `readThrough`），有面板盖着 Thread 时不推进；菜单关掉后这一条在可见区域里就会被记成读过。实现后在手机宽度下点一次确认。
- **守着「对 Router 隐藏」的测试**：`packages/coordinator/test/direct-leak.test.ts` 和 `test/support/hidden.ts` 规定了哪些 `expects` 为空的记录工具读得到。新记录属于读得到的一类，测试不该因它失败；失败了说明规则理解有出入，先报告。
- **假 Server 要跟上**（可靠性清单 R1）：`apps/web/src/storybook/fake-server/coordinators.ts` 的 `switchCoordinatorRouter` 在 `next` 而且之前没要求过时，也要往演示的 Thread 追加这条记录；`apps/web/test/coordinator-fake-contract.test.ts` 有换会话的对照测试，一起改。
- **联调的冒烟检查**：`apps/e2e` 的 Coordinator 冒烟检查覆盖手动换 Router 会话（W4 的正常路径），它对 Thread 的断言要是按条数或按末条写的，会被新记录碰到，跑一次看。审阅时看过它只按 `session_switched` 过滤，预计不受影响。
- **两个提交之间契约检查是红的**：`packages/http` 按规则单独先提交，这时接口的指纹已经变了、版本号还没加，契约检查会报「API fingerprint changed」。上一次加版本也是这样分的（`c2e4850c` 先提交 `packages/http`，`e7eb9cb2` 再提交版本号、`api-contract.ts` 和 `api-history.json`）。两个提交连着做完，不在中间跑收尾。`--base HEAD` 照规则写就行：它只用来核对 `contracts/api-history.json` 是只追加的（`packages/connection/src/contract.ts` 的 `verifyHistory`），先提交了 `packages/http` 不影响。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- **块的位置**：`apps/web/src/lib/coordinator-thread.ts` 的 `placeBlocks`（166 行起）。每一块的 `after` 是「画在哪条记录之后」：先取它最后一条输入的 `seq`；再看夹在最后一条输入和第一条输出之间的记录，时间不晚于这一批 `createdAt` 的算在块前面（把 `after` 推到它）。排序用 `sortsAt`（212 行）：块是 `after + 0.5`，独立的记录是自己的 `seq`。
- **排序和缺页间隔各用一个函数**：`items.sort((a, b) => sortsAt(a) - sortsAt(b))`（150 行）只比一个数，相等时靠原来的先后；传进来的 `entries` 不保证顺序（`CoordinatorWorkPage.tsx` 64 行写着「any order」）。一段没读到的记录画在哪，由 `withGaps`（229–254 行）用 `startsAt`（205–209 行）决定：独立的记录取自己的 `seq`，块取 `after`，间隔画在第一件「起点在它之后」的东西上面。
- **块的边界情形**：`placeBlocks` 里 `floor` 让后一块的 `after` 不小于前一块，所以相邻两块的 `after` 可能相等；还没有输出的块，第一条输出的位置 `first` 是 `Infinity`。块的摘要（`BlockRef`）有 `createdAt`、输入的首末 `seq`、输出的首条 `seq`，没有输出的末条。
- **为什么排错**：Server 在同一个事务里先建这一批（`packages/coordinator/src/control/delivery.ts` 的 `pump` 取 `ctx.now()` 当 `createdAt`），再拼简报、开新会话，最后 `recordSwitch` 再取一次 `ctx.now()` 写 `session_switched`。两个时间不相等。live 上那一次：这一批 `created_at` 是 `07:53:48.686Z`，换会话记录是 `07:53:48.700Z`。
- **上一次修复没盖住**：KI-161 的修复（`e4edd4cf`）在注释里写了换会话记录「站在它跟着的那一块上面」，但只在两个时间落在同一毫秒时成立。`apps/web/test/coordinator-thread.test.ts` 里那条 property test 给换会话记录用的是和取走相同的时刻（`ms(clock)`），所以没测出来。
- **要求换会话**：`packages/coordinator/src/commands.ts` 的 `switchRouterSession`。停在一批话上：`now`，当场重试，`startAttempt` 里写 `session_switched`。没有会话：`none`。其余：`next`，第一次要求时 `setRouterSwitch(tx, id, true)` 加 `ctx.changed(id)`，已经要求过的什么都不做。
- **只给用户看的记录怎么写**：同一个文件的 `lifecycleEntry` 和 `delivery.ts` 的 `recordSwitch`，都是 `appendEntry` 一条 `kind: 'system.event'`、`from: 'system'`、`expects: null` 的记录。`appendEntry`（`control/thread.ts`）每次都 `ctx.kick`。
- **`in-project` 的会话在自己的回合里时不送**：`delivery.ts` 63 行，`session?.mode === 'in-project' && session.inTurn && !coordinator.routerSwitch` 时直接返回。
- **不送 Router、不进简报**：下一批只取 `expects` 有值的（`control/thread.ts` 的条件）；简报的 `forRouter`（`composer/brief.ts`）只留 `expects` 有值的、`router.call` 和 `router.turn_end`。
- **Agent 的工具读得到**：`tools/router-tools.ts` 的 `list entries` 和按编号读，只滤掉 `entries.ts` 的 `hiddenFromRouter` 那一类（用户在 Worker 会话里说的话和只由它引起的回合）。读出来的文字由 `composer/batch.ts` 的 `entryText` 给：`session_switched` 有一支（`sessionSwitchedText`，在 `packages/prompts/src/coordinator/worker.ts`），不认识的事件落到 `JSON.stringify(content)`。
- **Web 的文字**：`systemWords`（`coordinator-thread.ts` 538 行起）给每种系统记录一句话；`switchWords('requested')` 是「你要求的」。`router.switchRequested` 在页面的 Router 数据里已经有（`TitleMenu.tsx` 用它决定按钮可不可点）。手上的 Thread 有没有读到末尾看 `reading.hasNewer`（`ThreadColumn.tsx` 193 行，为真时只有历史页）。
- **菜单**：`features/coordinator/TitleMenu.tsx` 的 `SwitchRouter`；文字在 `lib/coordinator-lifecycle.ts`。设计依据是 `kb/plans/coordinator/web.md` 71–77 行，只规定了菜单里的说明。

### 逻辑变动

**A1（只改 `apps/web`）**

`lib/coordinator-thread.ts` 里四处一起改，缺一处就会在下面列的某种情形里画错：

- **认出每条换会话记录跟着哪一块**。对每条 `who` 是 `router` 的 `session_switched`（`seq` 记作 s），候选是「最后一条输入的 `seq` 小于 s，而且还没有输出、或第一条输出的 `seq` 大于 s」的块。只有一个候选就是它。有几个候选时，取 `createdAt` 不晚于这条记录时间的那些里编号最大的一块；候选都没有 `createdAt` 就取编号最大的。没有候选的不跟任何块，照旧按 `seq` 画。会出现几个候选的两种情形：
  - 前一块没有输出（范围的上界是 `Infinity`），后一块的换会话记录也落在它的范围里。应该归后一块。
  - 一批停住以后用户又说了一句（这句话后来成了下一批的输入），再点「换一条会话再试」。这条换会话记录也在下一块的最后一条输入之后、第一条输出之前。应该归停住的那一块：下一块那时还没取走。
  - **实现时改了（2026-12-15）**：上面「先按 `seq` 范围筛候选、只在有几个候选时比时间」被 property test 反驳了两次。一批有了输出之后才换的会话（重试到一半），会落进别的块的范围：后一块的话在它之前说的、还没有输出（只有这一个候选，被挂到了后一块），或更早一块从没有输出（范围到 `Infinity`，被挂到了更早那一块）。改成先认出写这条记录时正在处理的那一批：取走不晚于这条记录、最后一条输入在它之前的最后一块（没有 `createdAt` 的只看输入）；再看它在这一批第一条输出之前才画在块上面，否则照旧按 `seq`。上面两种情形结果不变。认出的这一批不在这一页上时不挂（照旧按 `seq`）；为此候选也看页面摘要里有、这一页没有的块。
  - 时间判断不看的只是挂到块上的那些。没挂上的（有输出后才换的）照旧参与：否则后一块取走后它会从块上面跑到块下面，打破「相邻两步先后不变」（seed 21 抓到的）。
- **块的 `after` 的算法不变，但时间判断不看这种记录**：同一毫秒时不再靠它把 `after` 推过去。否则两条规则各管一半，同样的数据差 0 毫秒和差 14 毫秒走的是两条路。
- **排序从比一个数换成依次比几段**：先比位置（块和跟着它的换会话记录都用这一块的 `after + 0.5`，别的照旧用自己的 `seq`），再比块的编号 `n`，再是「换会话记录在它的块前面」，最后比 `seq`。不用 `after + 0.25` 这种只挪一个数的办法：相邻两块的 `after` 相等时，后一块的换会话记录会跑到前一块上面；同一块换了几次的会并列，先后就靠 `entries` 进来的顺序了。
- **`startsAt` 也要跟着改**：跟着某一块的换会话记录返回这一块的 `after`，不返回自己的 `seq`（给这条记录带上它跟的块，或一个 `anchor`）。不然它前面一段没读到的记录会被画到它上面，也就是块的上面，而那一段里的记录读到以后是画在块下面的。
- 更新 `placeBlocks` 上面那段注释里关于换会话的一句。
- 第一条输出之后才写的换会话记录（重试到一半才换、已有输出）不在这个范围里，仍按 `seq` 画在块后面，加一句注释说明是有意的。

**A2**

- `packages/coordinator`：
  - `types.ts` 加内容类型。
  - `commands.ts` 的 `switchRouterSession`：在 `next` 而且 `!coordinator.routerSwitch` 的那个分支里，和 `setRouterSwitch` 同一个事务，追加记录（写法照 `lifecycleEntry`）。
  - `composer/batch.ts` 的 `entryText`：给 `switch_requested` 加一支，调 `packages/prompts` 的新函数。
- `packages/prompts`：加那个纯函数；逐字快照在 Coordinator 包的 `test/messages/` 里（`session_switched` 的原文在 `worker-words.txt`），照它加一种情形。
- `packages/http`：`SystemEvent` 加成员（单独提交）。
- `packages/connection`、`apps/server`：接口版本和契约记录。Server 把 Thread 记录的内容原样带出，确认不需要另加映射；有白名单就加上。
- `apps/web`：
  - `systemWords` 加一支；「还没生效」的半句要四条同时成立：`router.switchRequested` 为真、Coordinator 开着、手上的 Thread 读到了末尾（`!reading.hasNewer`）、这是最后一条 `switch_requested`。由调用处传进去或在调用处拼。只有历史页时手上最后的一条可能是以前的要求，所以要看有没有读到末尾。
  - 假 Server：`switchCoordinatorRouter` 的 `next` 分支追加同样的记录。
  - 故事：`pages/CoordinatorPages.stories.tsx` 的 `RouterModeAndSwitch`（974 行起，走 `next` 的那一个）补一条断言：点了以后 Thread 末尾有这一行。
- `apps/e2e`：`src/coordinator-bench.ts` 的 `RECENT_SYSTEM_EVENTS`（56–68 行）加 `switch_requested`，bench 打印最近的系统记录时才带上它，W4 的核对要用。
- 文档：见「实施步骤」最后一步。

### 实施步骤

A1：

- [x] 在 `apps/web/test/coordinator-thread.test.ts` 写复现：一批的 `createdAt` 是 `.686`，输入 `seq` 13（`.682`），`session_switched`（`who: 'router'`，`seq` 14，`.700`），输出 `seq` 15–17。期望画成「换会话 → 这一块」。看它失败。
- [x] 改那条 property test 的生成器：换会话记录的时间从 `ms(clock)` 改成 `ms(tick())`（可能同一毫秒，也可能晚几毫秒）；让它有机会在取走之后的某一步才写（重试时才换、还没有输出），中间可以夹别的记录；能生成没有输出的块、停住后先来一句话再换会话重试、同一块换两次。固定种子。
- [x] 给它加一条位置的性质，并先在没改的代码上看到它失败：现有的性质只说「相邻两步已经画出来的东西先后不变」，旧实现在晚 14 毫秒时也全过，所以它测不出这次的问题。生成器自己知道每条 Router 换会话记录是哪一批开始尝试时写的、当时这一批有没有输出；断言对着这个事实，不对着实现的推断：写的时候还没有输出的，画出来紧挨在那一块上面，中间只能有同一块的另一条换会话记录。原来那条性质继续成立。
- [x] 改 `placeBlocks`、排序和 `startsAt`，两条测试通过；补例子：同一毫秒（结果不变）、Worker 的换会话记录（不受影响）、已有输出之后才换（画在块后面）、没有输出的块后面跟着一块带换会话的、停住后来一句话再换会话重试、相邻两块 `after` 相等、同一块换两次而 `entries` 倒着给、取走和换会话之间夹着别的记录而这一段没读到（间隔画在块下面）。
- [x] `apps/web` 里跑 `pnpm test test/coordinator-thread.test.ts`；`kb/docs/coordinator/ui/02-work.md` 105 行写的还是「同一毫秒的算在上面」的旧规则，改成新的；提交（`apps/web` 加这一处文档，带 `Verified:` 尾注）。修完在 `私有归档·2026-12-14-known-issues.md` 的 KI-161 一节补一句：真实数据里两个时间差 14 毫秒，这次改成换会话记录跟着它那一批画。不登记新的 KI（用户定的）。

A2（每一步先写测试，看它失败）：

- [x] `packages/http` 加类型，单独提交；紧接着做下面的接口版本一步，两个提交之间契约检查是红的（见「风险与待定」）。
- [x] 接口版本、`api-contract.ts`、`pnpm api:contract --record --base HEAD`。**实现时改了（2026-12-15）**：112 已被 `ab0ec2ca`（释放后保留提问）用掉，这次是 112 → 113，契约清单是 `API_ROUTER_SWITCH_REQUESTED`。
- [x] Coordinator 包：在 `test/router-switch.test.ts`「switchRouterSession by the Router's state」那一组里加断言：空闲、没有话等着时 `next` 写一条 `switch_requested`（`expects` 为空），再要求一次不多写；处理中 `next` 也写；`none`、`now` 不写；写了之后没有新的一批、Router 状态不变、没有通知。再加：下一批的简报里没有它；Router 的 `list entries` 里有它，读出来是一句话。再加一条 `in-project` 的：会话在自己的回合里、有话等着时要求换，记录写下，等着的那一批随即送进新会话（先按「风险与待定」确认这是要的）。实现到通过。
- [x] `packages/prompts` 的文字和 Coordinator 包的逐字快照。
- [x] Web：`systemWords` 的测试（记录本身一句；`switchRequested` 为真、Coordinator 开着、读到了末尾、是最后一条时带后半句；缺任何一条都不带），假 Server 和对照测试，`RouterModeAndSwitch` 的故事断言。
- [x] `apps/e2e` 的 `RECENT_SYSTEM_EVENTS` 加 `switch_requested`。
- [ ] 对着真实 claude 走一次 `kb/docs/verification-steps.md` 的 W4（`apps/e2e` 里 `pnpm stack`，被测的 claude 用 Sonnet）：`switch-router` 之后 Thread 多一条 `switch_requested`，下一批进第 2 条会话、多一条 `session_switched`；新会话第一条输入的简报全文里没有 `switch_requested`；新 Router 答得上。再跑一次 Coordinator 冒烟检查。
- [x] 文档：`kb/docs/verification-steps.md` 的 W4「核对」加上新记录；`kb/docs/server-api.md` 讲 Thread 记录和 `switch-session` 的两处；`kb/docs/agent-messages.md` 的表里加一行；`kb/docs/glossary.md`「换会话」一条；`kb/plans/coordinator/web.md` 71–77 行补 Thread 上的这一行。
- [x] 收尾：根目录 `pnpm test --changed`、`pnpm typecheck`，改了 Coordinator 的故事就跑 `pnpm test:stories`，按打印的核对项逐项核对；各模块的改动按目录分开提交，带 `Verified:` 尾注。

### 测试与验证

| 验收标准 | 怎么验 |
|---|---|
| 1 | Web 的 `threadView` 测试（两条记录加一块的顺序）；真实 claude 的 W4 看一次 |
| 2 | A1 的复现测试，用上面那组真实时间 |
| 3、5、7 | Coordinator 包的测试（写不写记录），Web 的 `systemWords` 测试（后半句），故事断言（关掉菜单后 Thread 末尾有这一行） |
| 4 | Coordinator 包的测试（处理中 `next`）；Web 测试：`seq` 落在一块输出中间的 `switch_requested` 画在这一块下面 |
| 6 | Coordinator 包的测试（`now` 不写） |
| 8、9 | Coordinator 包的测试；W4 里看简报全文 |
| 10 | 接口版本闸门是现有行为，`api:contract` 通过即可 |
| 11 | Web 的 `systemWords` 测试（没读到末尾时不带后半句） |
| 12 | A1 的例子测试（同一块换两次）和那条位置的性质 |

可靠性清单按 diff 对：R1（假 Server 跟上）、R7（同一个状态的文字几处一致：菜单里的「下一批话生效」和 Thread 上的后半句）会命中。

发布：这一期改了接口版本，Web 和 Server 一起发；`./deploy_all.sh` 会结束会话，先问用户。A1 单独先发没有这个限制，但也要走同一个发布。
