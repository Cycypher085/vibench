---
created: 2026-11-20
tags:
  - reporter
  - web
  - session-pane
  - turns
  - design
---

# 回报按回合显示：回合卡和会话卡片的重新设计

总 plan：[index.md](index.md)（背景、共用的概念、两部分的设计目标）。设计稿已定稿（方案 A 第 2 版，2026-11-20），在 [`mockups/`](mockups/README.md)。下面的「功能与交互」已按定稿改写。

## PRD

### 背景

Reporter 每个回合交一份回报，界面却只在会话层面显示最近一份，不说是哪个回合的；会话栏的回合卡上看不到回报。详见总 plan 的「背景」。

### 目标

- 会话栏里每个回合都带着它自己的回报，折叠时也看得到，点开能读结论、看交上来的文件。
- 回合卡的第一条消息、最终回答、回报都能单独展开，展开整个回合有专门的入口。
- 会话列表里展开的卡片层次清楚，最后一回合的信息明确标成最后一回合。

本期分两步：先用 artifact 做设计，设计定稿后再实现。设计已定稿，下面写的就是定稿的做法；样式和细节以 `mockups/` 为准。

### 功能与交互

**1. 一个回合的回报里有什么**

一份回报包含：

- **开发**：这一回合做了开发、开发没做完、没做开发。只有做事的会话（初始、执行、手动新建的会话）有这一项，Code Review、验证、合并会话没有。
- **验证**：这一回合做了验证（带结论：通过、不通过、待你确认几项），或没做验证。
- **之后发生了什么**：比如开了验证会话、开了 Code Review、开发完成等你看、回合结束。早先回合的这一项是历史，说的是当时发生了什么。只在回报展开后显示（「之后」）。
- **结论**：Reporter 写的一两句话，说这一回合的结果和要你做什么。
- **交上来的东西**：验证报告、Code Review 报告、证据（截图、日志）、产物、plan。

要求：

- 文字一律用「这一回合」的口吻，不能读成整条会话的状态。定稿的说法（实现时写进术语表）：
  - 开发：做了开发、开发没做完、没做开发（原来的「开发完成」「不是开发」不再用）。
  - 验证：做了验证，后面跟结论标签（通过、不通过、待你确认 N 项）；没做验证。
  - 没有「开发」这一项的会话，第一个标签写它做了什么：交了 Code Review、合并成功；交了 plan 写「交了 plan」。
  - 做了的事画成带框的标签，没做的只写淡字；「回报」这个词不改。
- 交上来的文件和待你处理卡片上的一样，可以点开预览。

**2. 哪些回合显示什么**

| 情况 | 显示 |
|---|---|
| 这一回合有生效的回报 | 显示这份回报 |
| 最后一回合的 Reporter 正在整理 | 在最后一回合上显示「整理中」 |
| 最后一回合在重新回报 | 显示「整理中」，旧的回报在新的生效前仍可读 |
| Reporter 失败 | 在那一回合上显示「Reporter 没有回报」和原因 |
| 回合没有回报：Agent 没调用工具、停在提问或 plan 上、被打断、回报作废、Reporter 上线前的旧回合 | 什么都不显示，不写「没有回报」 |

- 回报一生效，对应的回合就显示出来，不用刷新页面。
- 只有最后一回合能重新回报。新的回报替换这一回合原来的回报，其他回合不受影响。

**3. 会话栏里的回合卡**

设计目标见总 plan「重新设计的两部分」。一张回合卡从上到下：标题行、回报、第一条消息、步骤那一行（刻度条和工具统计）、（展开时）中间的步骤、最终回答。

- **标题行**：回合号、用时、出错次数、状态。不再是按钮，也不再包着第一条消息；步数写在步骤那一行的展开键上。
- **回报紧跟标题，折叠时最多三行**：图标、「回报」、做了的事（带框的标签）、没做的事（淡字）开头，结论直接接在后面，整段最多三行，超出的截掉，多数回合不用点开。点这一段展开回报的其余部分：结论全文，验证的待确认项、验证报告那一行、证据格子、产物，「之后」和交的时间；最后一回合的回报底部还有「重新回报」。点开回报只展开回报。结论本来不到三行、也没有别的部件时不能点。
- **第一条消息能单独展开**：用户的消息折叠时是「你」加第一行，右边写多少字，点开显示全文，末尾有「收起消息」。Server 代发的消息：一小行写它是什么（`messageOriginNote`）和字数，下面一行是原文的开头（标题符号去掉、换行变成空格，一行截断）；点开就是「发给 Agent 的原文」全文，不再另有「原文」按钮。放得下的短消息不能点。
- **最终回答能单独展开**：折叠时三行纯文字，点开按 Markdown 显示全文，末尾有「收起回答」。不超过三行的不能点。
- **展开中间的步骤**：入口在步骤那一行的右端，写「展开 N 步」，按下陷进去写「收起 N 步」；展开的步骤末尾再放一个「收起 N 步」。展开的只是第一条消息和最终回答之间的步骤，回报、第一条消息、最终回答各自的折叠不变。点第一条消息、最终回答或回报都不会展开步骤。没有中间步骤的回合没有步骤那一行，也就没有展开键。
- **刻度条展开后不消失**：
  - 步骤展开时，步骤那一行贴在会话栏顶上，直到这个回合滚出视野。
  - 指着一个刻度（桌面悬停，或键盘移到上面）时，工具统计换成这一步：第几步、什么工具、摘要；移开恢复。
  - 按下刻度就定位：步骤没展开的先展开，滚到那一步，那一行亮一下（和从动态定位过来的亮法一样）。最后一个刻度是最终回答，按它只滚到回答，不展开步骤。
  - **刻度条标出视野里的步骤**：步骤展开后，随着上下滚动，刻度条标出当前在视野里的是哪几步，刻度条同时当位置指示器用。设计稿里没画，样式实现时定，截图给用户看（2026-11-20 用户同意加）。
- **步骤的节点**：工具调用的节点改成提示符一样的 `>`：平常灰色；出错红色，右边写「出错」；正在跑蓝色并呼吸，右边写「正在跑」。文字段落仍是圆点。时间线上其他地方的工具调用条目一样。
- **便于上下对比**：靠回报开头的标签，有框的回合就是做了事的回合；标题行不另挂标签。
- **现有内容保留**：刻度条，以及折叠时也要看到的那几条照旧在：中途的消息、停掉后台任务、上下文已清空、压缩、在等的请求、没成功的打断、不正常的结束。步骤展开时它们按时间顺序出现在步骤里。
- **展开、收起时被点的地方留在原处**，页面不跳。
- **展开状态**：单独展开的消息、回答、回报，和展开步骤一样，在 Workbench 换 Issue、换会话、换 Tab 时不丢，刷新后折起。
- **手机**：所有信息都点得到，每个能点的部位整行是按钮，高至少 40px。没有悬停：点刻度直接定位，工具统计换成点中的那一步。刻度太小点不准，按住在刻度条上滑动可以换着看，松手定位。
- **键盘**：刻度条是一个 Tab 停靠点，左右键在刻度间移动，回车定位（现有行为）；新的展开入口都能用键盘操作，带 `aria-expanded`。

**4. 会话列表里展开的会话卡片**

设计目标见总 plan「重新设计的两部分」。卡片现在有：标题、Agent 配置和回合数、最后一回合怎么结束的和 Agent 最后的话（会话有总结时换成总结的第一句）、回报、Agent 正在做的事、在等你回答什么、Code Review 和验证的结论，以及底部的「在会话栏打开」和「删除会话」。要求：

卡片分三层，从上到下和时间线同一个方向：

- **这条会话**：标题、配置、「N 个回合」，有总结时的总结。Code Review 和验证的结论是这条会话最近一次交的，收成一行写清：结论标签、第几次、哪个回合交的、时间、「看验证记录」。原来卡片里整段的结论和待确认项不再重复。
- **最后一回合**：单独一块，标题写「最后一回合 · 回合 N · 结束时间」，右端「在会话栏看」打开会话栏并定位到这个回合（手机上整行标题是按钮，写「去看」）。块里是怎么结束的、Agent 最后的话（两行），以及这一回合的回报（和回合卡一样最多三行）。回合号和会话栏里那张回合卡上的号一致。
  - 回报只认这一回合自己的：没有回报时不显示更早回合的回报，也不写「这回合没有回报」。
  - 整理中、Reporter 失败时，回报那一段换成对应的一行。
- **现在**：Agent 在工作或在等你回答时才有，在最下面，紧挨着操作。
  - Agent 在工作：已结束的那块改叫「上一回合」，结束那一行收成一行；「现在」写灯、哪一回合进行中、多久、Agent 正在做的那一步。
  - 等你回答：「现在」写「等你回答：N 个问题」，用灯（按 Issue 等你的类别着色）、粗体、加深的边框和上面分开，底色不涂类别色；带「去回答」键，打开会话栏并定位到那个提问。
- 「在会话栏打开」「删除会话」保留。

**5. 其他显示回报的地方**

- 会话栏头部（平板和桌面）和手机会话页的「回报」那一块去掉，回报交给回合卡显示。总结、验证记录、Code Review 记录、配置照旧。
- 「重新回报」按钮留着，可用条件不变（`canReport`），总是对最后一回合跑。它出现在：
  - 桌面和平板：头部总结那一栏，和现在一样。
  - 手机：头部第一行，ghost 键；「删除会话」收成只有图标（带 `aria-label`）给它让位。不能按时照旧置灰，按下写「整理中…」，失败的原因显示在标题下面。
  - 最后一回合的回报展开后的底部；最后一回合 Reporter 失败时，失败那一行右边。更早回合的回报和失败上没有这个键。
- 待你处理卡片的结构不变。

### 不做的事

- 不改刻度条的画法（一个刻度一步、按状态着色）和工具调用条目的内容。本期只改刻度条的去留、贴顶、定位和视野指示，以及工具调用的节点。
- 不改回合怎么划分。
- 不改待你处理卡片的结构，不改 Issue 的状态和后续会话规则。
- 不显示被替换或作废的回报，也不显示一个回合的历次回报。
- 动态（Issue 的事件流）里的回报事件不变。

### 验收标准

- [x] 用 agent-session-manager#2 那样的两回合数据：会话栏里回合 1 的回报以「做了开发」「没做验证」开头，回合 2 以「没做开发」「没做验证」开头，结论接在后面最多三行，两个回合折叠时都看得到。
- [x] 点回合上的回报，能读到结论全文和交上来的文件，步骤不展开。
- [x] 点第一条消息、最终回答，各自展开全文，步骤不展开；按步骤那一行的「展开 N 步」才展开步骤，展开后第一条消息、最终回答仍按各自的折叠显示。
- [x] Server 代发的第一条消息折叠时显示说明和原文开头一行。
- [x] 展开步骤后刻度条还在；按一个刻度，滚到那一步并亮一下；按最后一个刻度只滚到最终回答。步骤没展开时按刻度，先展开再定位。
- [x] 步骤展开后上下滚动，刻度条标出的步骤跟着变。
- [x] 展开的步骤里，工具调用的节点是 `>`，出错的是红色并写「出错」。
- [x] 没有回报的回合（直接回答、被打断）上不出现回报，也不出现「没有回报」。
- [x] 最后一回合整理中显示「整理中」；Reporter 失败时显示原因；重新回报生效后，最后一回合换成新的回报，前面的回合不变。
- [x] 回报生效后，不刷新页面，回合上就出现回报。
- [x] 会话卡片上，最后一回合那一块写明「最后一回合 · 回合 N」，回合号与会话栏里的回合卡一致；点「在会话栏看」定位到那一回合。
- [x] 最后一回合没有回报、更早回合有时，会话卡片不显示更早回合的回报。
- [x] 会话栏头部不再有「回报」那一块；「重新回报」在桌面的总结那一栏、手机头部第一行、最后一回合的回报展开后的底部都能按。
- [x] 手机宽度下，回报、单独展开、展开步骤、刻度定位都能点到，不依赖悬停。
- [x] 换 Issue、换会话再回来，单独展开的内容仍展开；刷新后折起。

## Tech Design

界面怎么画以 `mockups/` 里定稿的设计稿为准。下面写数据、状态和组件的改法；涉及样式和位置的，只写到「按设计稿」。

### 现状

**Server**

- **回报的存储**：`session_reports`（`apps/server/src/db/schema.ts:1318` 起）。
  - 状态：`staged` → `applied`，或 `superseded` / `void`。
  - `turn = sessions.reportTurn`，即回报开始时会话的 `turnCount`，也就是第几个 `turn_end`（`apps/server/src/domain/reporter.ts:91`、`:224`，`reports.ts:66`）。
  - 已生效的行不会被替换。重新回报会在同一个 `turn` 上再加一行 `applied`，所以每个回合取最新生效的那一行。
  - 文件在 `session_report_files`，`role` 有 `report`、`review_report`、`plan`、`evidence`、`artifact`；生成的提交经 `submissions.reportId` 指回回报。
- **`Session.report`**：在 `toSessionView`（`apps/server/src/domain/views.ts:156`，`report` 在 `:183`）里拼。
  - `status`、`error` 来自会话的 `reportStatus`、`reportError`，其余字段来自 `latestSubmissionsOf`（`apps/server/src/domain/submissions.ts:199`）取的**最近一份**生效回报，不管是哪个回合的。
  - `reportTurn` 和回报的 `turn` 都没有下发。没有列出一条会话全部回报的接口。
- **两个由此来的错位**：
  - 最后一回合没调用工具、不跑 Reporter 时，`reportStatus` 停在上一回合的 `reported` 或 `failed`，`Session.report` 照样显示上一回合的。
  - 新输入在整理中到来时，`cancel` 把 `reportStatus` 设成 null，`Session.report` 整个变成 null，之前生效的回报也就不显示了。
- **推送**：回报生效时 `reports.ts:187` 推 `session.updated` 和 `issue.updated`；重新回报、取消、失败也都推 `session.updated`。`turn_end` 条目不推。`finishFollowUp`（`apps/server/src/domain/sessions/service.ts:2351-2362`）改 `followUpAt` 时，有时什么都不推。
- **回合号**：Server 的 `turnCount` 数的是 `turn_end` 条目，包括额度用完的空结束、只有压缩的块、原地转成 `turn_end` 的打断（`apps/server/src/domain/sessions/ingest.ts:392-406`）。

**Web**

- **回合卡**：`apps/web/src/features/workbench/TurnCard.tsx`。
  - 标题按钮把「回合 N · 步数 · 用时 · 状态 · ⌄」和第一条消息（`openingLine`）包在一起，点哪里都展开整个回合。
  - 折叠时：刻度条（`Strip`），以及几类必须看到的条目。
  - 最终回答 `ReplyPreview` 用 `line-clamp-3` 显示纯文本，不能单独展开。
- **回合号**：`apps/web/src/lib/turns.ts` 的 `toBlocks`、`isTurn`、`turnNumbers(blocks, turnsBefore)`，只数有内容的块，和 Server 的 `turn_end` 数可能不同（`kb/docs/web/data.md`「回合号」）。一个块的结束条目是 `turnOf(block).end`，可能是 `turn_end`、`session_ended`、`session_interrupted`。
- **展开状态**：`openedTurns` / `toggleTurn`（`apps/web/src/features/workbench/workbench-context.ts:68`），由 `useOpenedTurns`（`use-issue-frame.ts:14`）放在页面级的 `useState` 里，按块的第一条记录的 id 记；换 Issue、会话、Tab 不丢，刷新后丢。
- **会话卡片**：`apps/web/src/features/workbench/SessionCard.tsx`。
  - `:89` 用 `session.turns`（Server 数的）写「N 个回合」。
  - 结果一栏用 `lastResult(items)`（`apps/web/src/lib/session-card.ts:122`），会话有总结时换成 `summarySentence`。
  - `:102` 的 `<SessionReport compact>` 显示最近一份回报，这就是本期要修的错位。故事里已有复现：`apps/web/src/storybook/scenes/reports.ts` 的 `designReported(true)`，回合 2 没有回报，卡片显示的却是回合 1 的。
- **回报的文字**：`apps/web/src/lib/session-report.ts` 的 `reportLine(session, sessions)`，`DEVELOPMENT` 里 `none` 是「不是开发」；`followUpLine` 按 `previousSessionId` 找后续会话。
- **回报那一块**：
  - `SessionReport.tsx`：`SessionReport`、`SessionReportAgain`、`ReportSection`。
  - 会话栏头部：`SessionHeader.tsx:83-89` 在显示总结时用 `SessionReport`，在手机会话页用 `SessionReportAgain`。
  - 「重新回报」按钮：`SessionSummary.tsx` 的 `useReportAgain`。
- **待你处理里回报的部件**（`apps/web/src/features/workbench/PendingAction.tsx`）：
  - 模块私有：`ReporterNote`（`:318`）、`RecordBlock`（`:388`）、`ReportLine`（`:413`）、`ReportArtifacts`（`:803`）。
  - 纯函数可直接复用：`apps/web/src/lib/attention-report.ts` 的 `reportParts`、`reportFiles`，`apps/web/src/app/queries.ts:385` 的 `useReportSubmissions`，`SubmissionSection.tsx` 的 `Conclusion`。
- **同步**：`apps/web/src/lib/sync.ts`。
  - `storeSession`（`:359`）处理 `session.updated`，已经有「验证、Code Review 变了就重读提交」的先例（`:365-374`）。
  - `storeItem` / `upsertItems` 处理条目推送。
  - 重连时 `afterReady` 让不由推送维护的查询失效。

### 方案

新增一个读接口，列出一条会话每个回合最新生效的回报，每份回报带上它那个回合的 `turn_end` 条目 id。`Session.report` 加一个 `turnItemId`，说明「整理中 / 失败」指的是哪个回合。Web 按 `turn_end` 条目 id 把回报对到回合卡上。会话卡片的「最后一回合」和回合号都从同一份时间线算，和会话栏一致。

关键决策：

- **按 `turn_end` 条目 id 对，不按回合号对**：Server 的回合号和 Web 回合卡的号不是一回事。条目 id 两边都认，不用 Web 去推算第几个 `turn_end`。
- **单独的列表接口，不把回报塞进 `turn_end` 条目**：
  - 否决「生效时把 `reportId` 或摘要写进 `turn_end` 的 data 再推送」。条目视图在 `insertItem`、`updateItem`、`ingest.ts`、`plan-removal.ts`、`service.ts` 多处生成，都拿不到回报。
  - 之后任何一次重推这条 `turn_end`（比如 `settled()` 去掉 `backgroundPending`），没带上这个字段的话，就会冲掉 Web 已有的回报。
  - `outcome`、`followUpAt` 之后还会变，又要再推。
  - 回报的内容（结论、文件）终归要从别处读。
  - 列表接口一次返回整条会话的回报（每回合最多一份，量很小），不分页，不受时间线读到哪里影响。
- **`Session.report.turnItemId`**：整理中、失败只属于最近一次尝试的那个回合（`reportTurn`）。Web 只在那个回合上显示「整理中」「Reporter 没有回报」，不再挂到之后没跑 Reporter 的回合上。`Session.report` 原有字段不变，待你处理照旧用它（按 `attention.reportId` 对）。
- **最后一回合的回报只从列表里按条目 id 取**，取不到就没有，不回退到 `Session.report` 的字段。
- **回合号在 Web 算**：会话卡片写的「最后一回合（回合 N）」和「N 个回合」都用 `turnNumbers` 对已读的时间线算出的号，和会话栏回合卡一致；不再用 `session.turns`。会话卡片本来就读这条会话的时间线（和会话栏共用）。
- **不在回合卡上的回报**：回报对应的 `turn_end` 不在任何回合卡里时，跟着那个块逐条画，放在它的结束条目之后，不挪到别的回合卡上。这种块只有压缩或额度用完的空结束，比如压缩之后点了重新回报。
- **跨回合的回报**：后台任务没结算时，一份回报可能覆盖几个回合。它只挂在最后那个回合（它的 `turn_end`）上，前面的回合不显示。
- **单独展开的状态和 `openedTurns` 放在一起**：同样是页面级、按块的第一条记录的 id 加部位记，寿命和展开整个回合一样。否决 `useEntryState`：会话栏的记录本来就不按历史记录项记（`kb/docs/web/workbench.md`），两套规则会打架。

### 数据变动

没有表结构变动，旧数据不用迁移：`session_reports.turn` 和 `session_items` 足以算出条目 id。Reporter 上线前的回合没有 `session_reports` 行，自然不显示。

**HTTP**（`packages/http`，单独提交）：

```ts
/** 一个回合最新生效的回报。 */
export interface TurnReport {
  id: string;
  /** 这一回合的 turn_end 条目 id。 */
  turnItemId: number;
  development: Open<'done' | 'unfinished' | 'none'> | null;
  verification: Open<'done' | 'none'>;
  verdict: VerificationVerdict | null;
  confirmItems: string[];
  conclusion: string;
  outcome: ReportOutcome | null;
  followUpAt: string | null;
  /** appliedAt */
  at: string;
  submissions: { id: string; kind: SubmissionKind; number: number }[];
}
// GET /api/sessions/:sessionId/reports → { reports: TurnReport[] }，按 turnItemId 升序
```

- `Session.report` 加 `turnItemId: number | null`：`reportTurn` 对应的 `turn_end` 条目 id。旧数据找不到时为 null，Web 当作不知道是哪个回合，不显示整理中或失败。
- 加 `API_VERSION`，在 `apps/server/src/http/api-contract.ts` 加一个导出（对照 `API_SESSION_REPORT`，`:776`），`API_ROUTES` 加这条路由。在根目录运行 `pnpm api:contract --record --base HEAD`。

### 逻辑变动

**Server**

- `domain/reports.ts`（或新文件 `domain/turn-reports.ts`）加 `turnReportsOf(tx, sessionId)`：
  1. 取这条会话的 `applied` 行（用 `session_reports_subject` 索引），每个 `turn` 留 `appliedAt, id` 最新的一行。
  2. 按 id 升序取这条会话的全部 `turn_end` 条目，第 N 份对应 `turn = N`。对不上（N 超出）的回报不返回。
  3. 用 `submissions_report` 索引取每份回报的提交 `{id, kind, number}`，取法同 `latestSubmissionsOf`。
- `views.ts` 的 `toSessionView`：`report.turnItemId` 用同样的规则从 `reportTurn` 算出。`SessionSubmissions`（`views.ts:143`）多带这一项，由 `latestSubmissionsOf` 一起查，避免每个视图多一次查询。
- `http/app.ts`：在 `POST /api/sessions/:id/report`（`:762`）旁加 `GET /api/sessions/:sessionId/reports`，权限和会话的其他读接口一样。

**Web 数据层**

- `lib/query-keys.ts` 加 `sessionReports(id)`。`app/queries.ts` 加 `useTurnReports(sessionId)`。
- `lib/sync.ts`：
  - `storeSession` 在 `report` 的 `id`、`status`、`turnItemId`、`outcome`、`followUpAt` 变化时让 `sessionReports` 失效，写法照 `touchSubmissions`。
  - `dropSessions` 把这个 key 一并清掉。
  - 它不由推送维护，重连时随 `afterReady` 失效。
- 新的纯函数（放在 `lib/turn-report.ts`，每个都有测试）：
  - `reportOfBlock(reports, block)`：块的结束是 `turn_end` 且 id 对得上时返回回报。
  - `attemptOnBlock(session, block)`：块的结束条目 id 等于 `session.report.turnItemId` 且状态是 `reporting` 或 `failed` 时，返回这个状态。
  - `lastEndedTurn(blocks, numbers)`：最后一个已结束的回合块和它的号；Agent 在工作时另外给出进行中的那个块。
  - 回报的文字：从 `lib/session-report.ts` 的 `reportLine` 拆出不依赖 `Session` 的 `turnReportLine(report, sessionId, sessions)`。说法改成「这一回合」的口吻，最终措辞按设计稿，同时改 `kb/docs/glossary.md`。`reportLine` 若还有调用者，就改成调它。
- 展开状态：`workbench-context.ts` 加 `openedParts: ReadonlySet<string>`、`togglePart(key)`，key 是 `${firstItemId}:${'opening' | 'reply' | 'report'}`。`use-issue-frame.ts` 的 `useOpenedTurns` 一并持有。各页面（`WorkbenchPage.tsx`、`use-issue-page-frame.ts`、`IssueSessionPage.tsx`、`PlanReviewRoute.tsx`）照现有的 `openedTurns` 接上。
  - `openedTurns` / `toggleTurn` 的含义从「展开整个回合」变成「展开中间的步骤」，key 不变；`RestartLines` 照旧用它。
  - `locate` 找到的条目在一张回合卡里时：是中间的步骤，才把步骤展开；是第一条消息、最终回答，只展开那一部位（`togglePart`）或只滚动，不展开步骤。改之前先找 `locate` 的全部调用者（刻度、动态、待你处理等），确认它们要的都是这个行为。

**Web 界面**（按设计稿）

- **`TurnCard.tsx`**：
  - 标题行不再是按钮；第一条消息从里面移出来，做成能单独展开的部件。代发的消息下面一行是原文开头：`plainPreview(text)` 的换行换成空格，CSS 截成一行。
  - `ReplyPreview` 改成能单独展开，展开后按时间线的方式显示（Markdown）。
  - 加回合上的回报部件：折叠时是一段（标签在前、结论接后，`line-clamp-3`），点开显示结论全文、待确认项、验证或 Code Review 的报告、证据、产物，以及「之后」；最后一回合的还带「重新回报」。
  - 展开时不再整块交给 `Lines`：第一条消息和最终回答仍用各自的部件；两者之间的条目按顺序画成步骤；最终回答之后的条目（在等的请求、没成功的打断、不正常的结束）照折叠时一样画在回答后面。
  - 展开、收起都调 `keepInPlace`，让被点的那个键留在原处（步骤那一行的键和步骤末尾的键都算）。
  - 新入口都要能用键盘操作，带 `aria-expanded`。
  - 整理中、Reporter 失败用 `attemptOnBlock`。
- **`Strip`**（`TurnCard.tsx`）：
  - 两种状态都画。展开键放在 `data-step-line` 那一行的右端。步骤展开时这一行 `position: sticky` 贴在会话栏的滚动容器顶上，范围是这张回合卡。
  - 指着刻度时换掉统计行、键盘的左右键和回车、按下调 `locate`，这些现在就有，照旧。
  - 手机滑动换着看：在刻度条上按住约 300ms 后进入滑动，`pointermove` 用 `elementFromPoint` 找最近的刻度设成 `pointed`，松手 `locate`。不按住直接划过去时照常滚动页面，不拦。
  - 视野指示：步骤展开时，用一个 `IntersectionObserver`（root 是会话栏的滚动容器）观察这个回合各步骤的 `li[data-item-id]`，把在视野里的 id 交给 `Strip`，给对应的刻度加标记。收起或卸载时断开。样式实现时定，比如在视野里那一段刻度下面画一条线。
- **工具调用的节点**：`apps/web/src/features/timeline/entries.tsx` 的 `ToolCallEntry`（`:345`，节点现在是 `Lamp`）换成 `>` 字形，颜色按状态（`LAMP` 那张表的对应关系：出错红、正在跑蓝并呼吸，其余灰），出错和正在跑另写文字。同时改 `apps/web/DESIGN.md`：One Axis Rule 里「a lamp for tool calls」改成 `>`，Lamps Are Not Ornaments Rule 里「a tool call」的说法一并调整。
- **回报部件的复用**：把 `PendingAction.tsx` 的 `ReporterNote`、`RecordBlock`、`ReportLine`、`ReportArtifacts` 改成接收回报对象（`{ id, submissions, … }`），不再接收 Issue；导出给回合卡用。待你处理照旧按 `attentionReport(issue)` 取回报再传进去，外观不变。
- **`SessionCard.tsx`**：按设计稿重排成三层。
  - 「最后一回合 · 回合 N」那一块：`lastEndedTurn`，结束方式取 `lastResult` 的逻辑，回报取 `reportOfBlock`（用回合卡同一个回报部件的折叠样子），整理中和失败取 `attemptOnBlock`。「在会话栏看」调 `locate` 定位到那一回合的第一条记录。
  - 进行中的回合和 `liveTail` 分开，放进最下面的「现在」；等你回答时「现在」带「去回答」，`locate` 到那个提问。
  - 验证、Code Review 的结论收成第一层的一行（`CardReview` / `CardVerdict` 改写），不再整段重复结论和待确认项。
  - 「N 个回合」改用 Web 算的号。
  - 不再用 `<SessionReport compact>`。
- **`SessionHeader.tsx` / `SessionReport.tsx` / `SessionSummary.tsx`**：
  - 去掉头部的 `SessionReport`；桌面的「重新回报」照旧在 `SessionSummary` 里。
  - 手机（不显示总结时）不再画 `SessionReportAgain` 那一块，改成第一行的 ghost 键（`useReportAgain`），「删除会话」收成只有图标；失败原因显示在标题下面。
  - 可用条件仍是 `canReport`（`lib/reporter.ts`）。`SessionReport.tsx` 里不再有调用者的导出删掉。
  - 回合卡上最后一回合的回报展开后的底部、失败那一行，也放 `useReportAgain` 的键。
- 回报所在的块不画成回合卡时，`SessionPane.tsx` 逐条画那个块之后，接着画回报部件。

**假 Server 和故事**（`apps/web/src/storybook/`）

- `fake-server`：
  - `reportTurn`（`fake-server/submissions.ts:585`）生效时，把回报按这一回合 `turn_end` 的 id 记进会话的回报列表，设置 `session.report.turnItemId`。
  - 加 `GET /sessions/:id/reports` 的处理。
  - 重新回报替换同一回合的那一份。
- 场景：
  - 新加 `scenes/reports.ts` 的两回合场景，照 agent-session-manager#2：回合 1 开发完成、没做验证；回合 2 只改了文档、没做开发、没做验证，结论写截图权限的事。
  - 已有的 `designReported(true)` 用来守「最后一回合没有回报时，会话卡片不拿回合 1 的顶替」。
  - 加一个最后一回合 Reporter 失败、再下一回合没跑 Reporter 的场景，守「失败只挂在那一回合」。
- 故事（`src/pages/IssuePage.stories.tsx`、`WorkbenchPage.stories.tsx`）：
  - 改已有的断言：`DesktopReports`、`PhoneReport`、`PhoneReportAgain`、`TurnWithoutReport`、`DesktopBackgroundStopped`、`FailedReport`。
  - 加故事：两回合的回合卡（桌面、手机）；会话卡片的「最后一回合」。
  - 刻度条的断言：展开步骤后 `[data-strip]` 还在；按一个刻度后对应条目 `data-lit`；按最后一个刻度，步骤不展开。视野指示放进 `pnpm test:stories` 的浏览器测试（同「滚动跟随」）：展开步骤、滚动，标记跟着变。
  - 每页几个故事，只断言能打开、关键内容在（根目录 AGENTS.md「测试」）。

**文档**

- `kb/docs/web/workbench.md`：
  - `:149-161` 会话列表和展开的卡片（回合号的说法也改）。
  - `:163-181` 会话栏的回合卡（各部位的展开、步骤那一行、刻度定位和视野指示）、总结和重新回报、展开了哪些回合。
  - `:441-454` 代码在哪。
- `kb/docs/web/data.md`：`:48-56` 回合号（会话卡片改用 Web 算的号）、`:41-46` 同步。
- `kb/docs/server-api.md`：
  - `:1528` `Session.report`（加 `turnItemId`）。
  - 加 `GET /api/sessions/:id/reports` 一节。
  - `:1569` `turns`、`:2587-2617` 推送。
- `kb/docs/glossary.md`：
  - `:403-408` Reporter 与回报：每回合的回报、开发的显示名。
  - `:295` 回合。
  - 顺手删 `:412` 已不存在的 `ReportOpening`。
- `kb/docs/web/follow-ups.md:60-81`：结论和报告如果提到会话卡片上的回报，一并改。
- `kb/docs/storybook.md`：新场景。
- `apps/web/DESIGN.md`：One Axis Rule、Lamps Are Not Ornaments Rule 里工具调用的节点（见上）。

### 实施步骤

- [x] **设计**（2026-11-20 定稿）：选了**方案 A 第 2 版**，画板在 [`mockups/`](mockups/README.md)，在线画布 https://claude.ai/artifact/JLLVSFVyAFUnLmTTc3f45h 第 13 版。方案 B（回报放在回答之后、标题行挂标签）没采用，只有「展开键放在步骤那一行」并入了 A。
  - 第 2 版按用户意见改了五处：展开键从标题行挪到步骤那一行；展开后刻度条不消失、点刻度定位；回报折叠时最多三行；代发的消息加原文开头一行；展开后工具调用的节点改成 `>`。
  - 和原 PRD 的出入，已改进上面的 PRD，用户 2026-11-20 定稿时一并确认：
    - 说法定成「做了开发 / 开发没做完 / 没做开发」「做了验证 / 没做验证」加结论标签，「回报」不改名（原 PRD 举例的「这回合没做开发」不用）。
    - 回报折叠时是标签加结论最多三行，不是「一行事实」。
    - 「展开整个回合」改成「展开中间的步骤」：只展开步骤，第一条消息、最终回答、回报各管各的折叠。
    - 原「不改刻度条和工具调用逐条的显示」放宽：刻度条展开后保留、贴顶、标出视野里的步骤；工具调用的节点改成 `>`，`apps/web/DESIGN.md` 跟着改。
    - 标题行不再是按钮，也不挂开发、验证的标签。
    - 会话栏头部的「回报」那一块去掉；「重新回报」在桌面总结那一栏、手机头部第一行、最后一回合的回报上和失败那一行。
    - 会话卡片：三层；最后一回合不写「这回合没有回报」；验证、Code Review 的结论收成第一层的一行；等你回答时加「去回答」。
    - 设计稿之后加的（没画）：步骤展开后刻度条标出视野里的步骤。
- [x] **Server**：写测试（先失败）→ 实现 `turnReportsOf`、路由、`Session.report.turnItemId`，测试见下表。`packages/http` 的改动和 `API_VERSION`、`api-contract.ts` 单独提交，说明原因。
- [x] **Web 数据层**：写纯函数和同步的测试 → 实现 `useTurnReports`、`sync.ts` 的失效、`lib/turn-report.ts`、展开状态。
- [x] **假 Server 和场景**：补回报列表和 `turnItemId`，加上面三个场景。
- [x] **界面**：按设计稿改 `TurnCard`、回报部件（从 `PendingAction.tsx` 导出）、`SessionCard`、会话栏头部；补故事和断言。
- [x] **文档和术语表**（见上）。
- [x] **收尾**：已执行根目录 `pnpm test --changed`、`pnpm typecheck`、`pnpm test:stories`，并核对可靠性清单。在故事中截图。dev 当时未启动，在隔离 stack 验证了真实多回合会话。

### 测试与验证

| 验收标准 | 测试 |
|---|---|
| 两回合数据，各回合折叠时显示自己的回报 | 故事：新的两回合场景，断言回合 1、回合 2 各自的回报文字在折叠的回合卡里（桌面、手机） |
| 点回报只展开回报，能读结论和文件 | 故事：点回合 1 的回报，结论全文和文件格子出现，回合 1 仍是折叠（`aria-expanded`） |
| 第一条消息、最终回答单独展开，「展开 N 步」只展开步骤 | 故事：分别点消息、回答，步骤不展开；点「展开 N 步」，步骤展开，消息和回答仍是折叠的样子 |
| 代发的消息显示原文开头 | 故事：执行会话的回合 1 折叠时，有「按执行提示词生成的消息」和原文第一行 |
| 刻度条展开后还在，点刻度定位；视野指示 | 故事：展开后 `[data-strip]` 还在，点刻度后对应条目 `data-lit`，点最后一个刻度步骤不展开；浏览器测试：展开后滚动，刻度上的视野标记跟着变 |
| 工具调用的节点是 `>` | 故事：展开回合 2，出错那一步的节点是红色的 `>`，旁边有「出错」 |
| 没有回报的回合不显示回报 | 故事：`TurnWithoutReport`、`designReported(true)` 的回合 2 上没有回报部件，也没有「没有回报」 |
| 整理中、失败、重新回报 | Web 纯函数测试：`attemptOnBlock` 只认 `turnItemId` 那个块；Server 测试：重新回报后列表里这个回合换成新的那份，其他回合不变；故事：`FailedReport` 的失败显示在对应回合 |
| 生效后不刷新就出现 | `apps/web/test/sync.test.ts`：`session.updated` 带新的 `report.id` 时 `sessionReports` 失效并重读 |
| 会话卡片写明最后一回合和回合号，与回合卡一致 | 故事：两回合场景，卡片写「最后一回合 · 回合 2」，会话栏最后一张回合卡也是 2；纯函数测试：有只含压缩的块、额度用完的空结束时，`lastEndedTurn` 的号与 `turnNumbers` 一致 |
| 最后一回合没有回报时不顶替 | 故事：`designReported(true)` 的会话卡片里没有回合 1 的回报 |
| 头部不再有回报，重新回报的位置 | 故事：改 `PhoneReport`、`PhoneReportAgain`、`DesktopReports` 的断言：头部没有回报那一块，「重新回报」在设计稿定的位置 |
| 手机不依赖悬停 | 手机宽度的故事里，用点击走通回报、单独展开、展开步骤、点刻度定位 |
| 换 Issue、会话后展开状态还在，刷新后折起 | 纯函数或组件测试：`togglePart` 的 key；`WorkbenchPage` 故事里切会话再切回，展开的回报还开着 |

Server 测试（`apps/server/test/`，新文件或并入 `reports.test.ts`）：

- 每个回合只取最新生效的一份，`superseded`、`void`、`staged` 不返回。
- 第 N 份 `turn_end` 的 id 对得上，包括原地转成 `turn_end` 的打断和额度用完的空结束。
- `turnItemId` 在 `reportTurn` 为 null 或超出时为 null。
- 两回合各一份时，列表有两项、按 `turnItemId` 升序。
- 提交按 `reportId` 带上。

不改 Server 的会话逻辑、Dispatcher 和协议，所以不需要按 `kb/docs/verification-steps.md` 对着真实的 claude 走查。提交带 `Verified: unit, stories, manual`（manual 指在 dev 组和故事里看过）。

2026-11-20 独立验收。实现提交 `d27f2233`、`05a9a867`、`6ce81bba`，手机触区修复 `7f5989e6`。15 项标准全部通过。隔离 stack 上观察到真实回报推送和重新回报只替换本回合。手机步骤按钮此前与 1px 时间栏竖线重叠，修复后原触点和按钮中央均可展开。最终 2,849 项 Web 单测和 175 项故事通过。根类型检查仍有 FakeServer 使用旧 `HeldVersion.state` 的三处基线错误。

刻度条以深色短线标出视野内的步骤，超过会话栏可视高度四分之一时随内容滚动。iPhone 17 模拟器 Safari 通过普通滑动和长按拖动。物理 iPhone Safari 留在 [next-up](../../next-up.md) 等发布后复验。验收记录在 `tmp/2026-11-20-turn-reports/ui-check-report.md` 和 `tmp/2026-11-20-turn-reports/summaries/turnreports-ui-recheck-touch.md`。

### 风险与待定

- **视野指示的样式没画**：实现时定，在故事里截图给用户看过再提交。
- **刻度条贴顶在手机上可能太高**：100 多步的回合在手机上刻度条有三四行，贴顶会占掉不少屏幕。实现后截图看，太高就只在桌面贴顶。
- **手机滑动和页面滚动抢手势**：按住约 300ms 才进入滑动，划过去照常滚动；真机（iPhone Safari）上试一次，不行就先只做点按定位。
- **`locate` 的调用者多**：刻度、动态、待你处理都调它。改成「只展开步骤里的条目所在的部分」时，逐个确认原来的行为不变。
- **回报里的 plan**：Reporter 交的 plan 记在 `session_report_files`（`role = 'plan'`），生成的 plan 版本经请求条目（`via: 'reporter'`）挂在 Issue 上，没有直接指回回报的字段。回合上的回报先只按 `outcome`（`attention: 'plan'`）说「交了 plan，等你审阅」；要链接到那一版，实现时看 `reports.ts:234` 附近能否把版本 id 带进 `TurnReport`，不能就不链。
- **`followUpAt` 静默变化**：`finishFollowUp` 有时改了 `followUpAt` 不推送，回合上的「即将开验证会话」可能要等下一次失效才变成「开了」。后续会话一建好，`session.created` 会让会话列表更新，`turnReportLine` 按 `previousSessionId` 找到它，所以通常不受影响；实现时确认一遍。
- **Server 的 `turns` 与 Web 的号**：会话卡片改用 Web 算的号后，Issue 卡片等别处（`kb/docs/web/workbench.md:159`）仍用 Server 数的回合数，两处可能不同。这次不动别处，在文档里写清。
- **回报部件从 `PendingAction.tsx` 拆出**：待你处理那张卡片的外观不能变，改完对照它现有的故事（`DesktopReports` 等）截图比对。
