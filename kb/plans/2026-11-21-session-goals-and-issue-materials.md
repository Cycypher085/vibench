---
created: 2026-11-21
tags:
  - sessions
  - prompts
  - issue-items
---

# 新建会话时明确 Goal，在会话说明和 CLI 中查看 Issue 材料树

## PRD

### 用户要解决的问题

一个 Issue 可以先出 plan，再做几轮设计、返工和验证。Issue 描述记录整件事，未必能说清这一条会话要做什么。比如已有桌面和手机两套设计时，用户可能只想「把手机端筛选改成单选，给我看两种布局」。打开会话时，用户要能写下这个目标、看到发给 Agent 的原文；Agent 也要知道已有哪几批稿子、哪几版 plan，自己决定查阅哪些材料。

### 新建 session 与快捷返工

- 从手机 Issue 页或桌面 Workbench 新建会话，依次显示「模板」「Goal」「Name（可选）」，然后是可编辑的完整首条消息和会话配置。所有手动模板都需要 Goal，包括空白、规划、设计、返工、验证、Code Review 和自建模板。
- 选设计时，Goal 输入框实际填入「请根据 Issue 的描述来进行设计」。从「待你处理 → 返工」进入时，实际填入「按本次验证结果返工」。这两个默认值可以直接采用或改写；其他入口的 Goal 从空值开始，包括从普通模板选择器选「返工」。清空或只输入空白时，需要填写才能开始。Goal 最多 2000 个字符。
- 模板先按现有设置渲染。创建表单在正文末尾另起一段，放入英文前缀 `Goal: ` 和一个 Goal 标签。它沿用完整首条消息编辑器已有的变量标签交互，账号提示词和自建模板的作者无需声明。空白模板或规划开启 plan mode 且正文为空时，编辑器里只有前缀和标签。比如 Goal 填「只验证导出 CSV 的列顺序」，发送的原文就是 `Goal: 只验证导出 CSV 的列顺序`。
- Goal 输入框和标签编辑的是同一个值。用户改了正文里的交付要求，随后在上方把 Goal 从「设计筛选器」改成「只设计手机筛选器」，正文里的手改保留，标签立即显示新目标；点开标签把「手机」改成「平板」，上方输入框也随即更新。展开、收起标签与其他变量相同。发送时取当时的全文，标签所在位置写入当前目标原文，时间线、Agent 收到的消息和会话展示使用同一目标值。
- 删除整个 Goal 标签只移除它在消息中的引用。上方 Goal 仍保留并用于会话展示，此后改输入框也不补回标签。仅清空展开标签中的值时，标签仍在，Goal 输入框同步变空。发送要求 Goal 和最终全文均非空。
- 快捷返工保持直接开始的入口。「更多设置」展示同一份 Goal 和首条消息，来回操作只组装一次。角色提示词描述工作方式和交付要求，用户输入决定本次范围。已有 plan、验收报告或设计稿都可以作为上下文；例如只要求设计筛选交互时，材料的存在不会把任务扩大到整份 plan。
- Goal 输入适用于上述两个创建入口。新建 Issue 的初始会话、执行 plan、合并、rebase、自动接力和 Reporter 各自由已有入口启动。

### Name 和展示标题

- 创建时去掉 Title 输入框，Name 可留空。手填 Name 原样使用。留空时按同一 Issue 中的会话类型命名，第一条用英文类型名，之后加 `-1`、`-2` 等。例如已有一条设计会话，即使它由用户起名，再开设计会话也应生成 `design-1`。若候选名已被使用，顺延到下一个空闲名字。
- 自动接力开的验证和 Code Review 会话按同一条规则命名，和手动开的一起编号：一个 Issue 里先后开四次验证，不管哪几次是自动的，名字依次是 `verification`、`verification-1`、`verification-2`、`verification-3`。已有的会话不改名；执行、合并、rebase 的名字不变。
- 会话标题的显示顺序是 Title、Goal、首条消息首个非空行，Web 和 Agent 查到的一致。会话还没有 Title 时显示 Goal 的前 100 个字符，超出的部分用省略号代替。创建时不再把 Goal 截取一行写入 Title。显式查看首条消息时始终显示完整原文。
- Title 仍由 Reporter 在会话第一次回报时写。会话有 Goal 时，Reporter 依据 Goal 来写：抓住用户这次要做的重点，和 Goal 相近，但更简洁明了。比如 Goal 是「把手机端筛选改成单选，给我看两种布局」，Title 可以是「手机筛选改单选的两种布局」。写好后各处显示 Title，用户之后仍可以自己改。

### 会话说明和 CLI 中的 Issue 材料树

使用默认会话说明的新会话，都在系统说明里看到创建当时该 Issue 的完整目录。账号保存过自己的会话说明时，要在里面加上变量 `{{issueMaterials}}` 才有这棵树。按材料类型分组，按实际版本或提交逐项列出，不限最近三条。目录让 Agent 发现材料，不会指定它必须依据哪份材料工作。Reporter 仍使用自己的回报提示词。

以下是一个有过两轮设计的 Issue 的树。叶目录的括号说明里面有什么；系统说明到这一层就结束。树里的固定文字是英文，和会话说明、CLI 的其他输出一样；标题和文件名保持原样。plan 的状态和验证结论用 CLI 已有的写法（`pending`、`revised`、`executed`，`pass`、`fail`、`needs_user`），已失效的验证加 `invalidated`。

```text
Issue #42
├── Attachments (1)
│   └── mobile-reference.png
├── Plan (2 versions)
│   ├── v1 (revised)
│   └── v2 (pending)
├── Artifacts (2 submissions)
│   ├── #1 第一轮布局/ (3 files)
│   └── #2 手机筛选细化/ (2 files)
├── Verifications (1)
│   └── #1 (fail)
│       ├── report
│       └── evidence/ (4 files)
└── Code Reviews (1)
    └── #1
        ├── report
        └── evidence/ (1 file)
```

一个 Issue 有一份 plan，交一次增加一版。plan 的每一版在树里是一行，不是目录：正文存在 Vibench 里，用 `vibench plan show --version N` 读。树里不列 Agent 当时写 plan 的文件路径，那个文件之后常被改成别的版本，读它会读错。产物每次提交算一批，同名文件后来更新仍属于相应批次。验证和 Code Review 的报告、证据属于各次提交。旧的验证带验证方案时，在那一次下面多列一项 `verification plan`；没有报告时如实显示。整个 Issue 还没有材料时用一行说明。会话能用 CLI 时给出按类型查询的入口，之后出现的新材料可随时用 CLI 查询。重试和恢复沿用原会话创建时的说明。

CLI 提供 `vibench tree`。同一 Issue 的材料没有变化时，它默认输出的树与会话说明里的树逐字一致。会话开始后有人又提交了一批稿，重新运行命令能看到新的一批。以下选项可组合使用：

| 用法 | 看到的内容 |
|---|---|
| `vibench tree` | 全部材料类型，末层折叠，与上例相同 |
| `vibench tree --full` | 所有批次展开到具体文件，包括各批产物、每次验证及 Code Review 的报告、验证方案和证据；plan 的各版不展开，仍是每版一行。产物文件后面带它自己的版本号，如 `layout-a.html (v1)`，用 `vibench artifact layout-a.html --version 1` 就能读到那一版。文件内容仍通过对应读命令获取 |
| `vibench tree --type artifact` | 只看历次产物提交，每批一项 |
| `vibench tree --type artifact --full` | 只看产物，逐批列出当时提交的文件，即使同名文件出现在多个批次也各自保留 |

`--type` 可选 `attachment`、`plan`、`artifact`、`verification`、`review`。例如只查验收证据可运行 `vibench tree --type verification --full`。如果该类型为空，只提示该类型没有材料。

树里列出的每样东西都有读命令：`vibench submission verification --number N` 除了报告和证据，也给出那次验证的验证方案文件。

### 内置模板与 Goal 的关系

内置的规划、设计、返工、验证、Code Review 提示词各加同一句话：消息末尾有 `Goal:` 时，它决定这条会话的范围，照它做、不多做，Issue 描述、plan 和已有材料是背景。比如设计提示词默认要 2–3 个方案，Goal 写「给我看两种布局」时交两种。新建 Issue 的初始会话和自动验证、自动 Code Review 的消息里没有 `Goal:`，这句话不起作用。返工提示词去掉结尾的 `Problems:`，改成从 Goal 读要改什么；Goal 没点明问题时，照旧由 Agent 按最近一次验证和 Reporter 的回报自己判断。账号保存过的提示词保持原文。

### 验收标准

1. 在已有 plan 和旧设计稿的 Issue 选设计，可直接采用可见的默认 Goal，也可改成只涉及手机筛选的目标；首条消息末段与输入一致，正文里有说明 Goal 决定范围的那句话，没有因已有 plan 自动增加的设计任务。
2. 空白模板填写 Goal 即可开始，首条消息中只有前缀和输入原文。手动返工、验证、规划和自建模板都需要 Goal。快捷返工从简版到完整版保留输入，最终全文只有用户看到的内容。
3. 手改正文后从输入框修改 Goal，再展开标签修改 Goal，双方始终显示同一个值，正文的手改保留，发送文本与最后预览逐字一致。Goal 内的多行、首尾空白和看似模板变量的文字均能保留。 删除整个标签后再改上方 Goal，会话展示使用新 Goal，首条消息按已删标签的全文发送。
4. 同一 Issue 连开同类型会话，自动 Name 依次有序并避开已占名字；不同 Issue 各自计数。自动验证和手动验证交替着开，名字连续编号、没有重名，Code Review 同样；执行、合并、rebase 的名字和现在一样。旧 Title、仅有 Goal、两者都无的三种会话在 Web 和 Agent 端都能正确辨认；超过 100 个字符或带换行的 Goal 在会话列表里仍是一行。有 Goal 的会话第一次回报后得到 Reporter 依据 Goal 写的 Title，比 Goal 短，各处改为显示它。
5. 在设计、执行和自动验证等不同来源的会话的默认会话说明中，能数出全部 plan 版本、产物批次、验证和 Code Review 次数，并找到附件；看不到末层目录里逐个展开的证据或 plan 正文。更晚创建的会话能看到新增批次，旧会话重试仍看到原快照。保存过的自定义会话说明加上 `{{issueMaterials}}` 后有同一棵树，没加的没有。
6. 对同一份材料逐字比对默认 CLI 输出和注入的树。`--full` 能列出每次提交里的实际文件名和产物文件的版本号，按版本号能读到旧批次里的那一版；plan 各版在 `--full` 下仍是一行，不出现文件路径；带验证方案的旧验证能用 `submission verification` 读到方案；只选某一类型后其他分组消失，叠加 `--full` 仍只展开所选类型。新增一批后，CLI 反映新数据，旧会话保留原快照。

## Tech Design

### 两条数据流

1. **首条消息**。Server 用 `composeDraft` 渲染模板。创建表单在模板分段之后加入前缀文字段和绑定 Goal 的变量段；`draftFromSegments` 将变量段转为编辑器已有的标签。模板作者无需声明它，模板预览只展示模板内容。Web 提交 Goal 和编辑器最终全文，Server 经 `composeManual` 原样发送全文。
2. **材料树**。Server 的 `domain/prompt-inputs.ts` 在会话创建事务里读取材料元数据；`composeSessionNote` 调用共享纯函数 `renderIssueTree`（新增）生成默认树，作为会话说明新变量 `{{issueMaterials}}` 的值。默认会话说明带这个变量，保存过的自定义说明里写了它才渲染；设置页预览同走此入口。CLI 读接口用同一取数入口查询当下的数据，CLI 经 `@vibench/prompts` 公共入口调用同一个 `renderIssueTree`。重试与恢复使用存好的说明快照。

### 表单、模板与逐字发送

- 改 `apps/web/src/features/session/NewSessionDialog.tsx`、`lib/new-session.ts` 和 `lib/forms.ts`。表单状态承接 Goal 输入与标签编辑。固定前缀 `Goal: ` 是普通文字，后面为 Goal 标签；空行分隔非空模板和目标。值支持多行、首尾空白和字面量，沿用全空白校验，另加 2000 个字符的上限（`lib/forms.ts` 和 Server 的校验各一处）。标签仅在创建草稿时加入，不注册进模板语言；它的说明文字由 Web 给，不在模板的变量表里。
- **Goal 标签的 `value` 跟着当前文字走**。现有标签的 `value` 是 Server 填入的值，不变：收起的标签文字一旦不等于它就自动展开（`codemirror/tags.ts` 的 `tagsField.update`），整段替换一个收起的标签还会把它删掉（`removedBy`）。Goal 标签照这两条规则会在上方输入后立刻变成展开的文字，或者直接消失。所以给它一个标记（`PromptTag.bound`），并在 `tags.ts` 新增 effect `setTagValue`（标签 id 和新值）：同一个事务里替换这一段文字、把 `value` 改成新值、范围改成新文字的起止，不触发删除，展开或收起的状态不变。展开后在编辑器里改这一段，`tagsField.update` 同样把 `value` 更新成当前文字。于是 Goal 标签的文字始终等于 `value`：没有「还原」，不计入「改了 N 处变量」（`draftSummary`、`pendingSpread` 跳过它），收起时标签上显示的就是当前目标。
- **编辑器加一条绑定通道**。`SessionPromptEditor` 现在收到不是自己上报的草稿就整个重建状态，撤销记录和选区都丢。新增可选属性 `bound`（标签名和当前值）：值和文档里那个标签的文字不同时派发 `setTagValue`，不重建；这类事务不进撤销记录（`Transaction.addToHistory.of(false)`），编辑器里的撤销只撤编辑器里的改动。反方向照旧走 `onChange`：表单从草稿里读 Goal 标签的文字，和表单的 Goal 不同就更新表单。两个方向都只在值不同时才动，不会来回触发。合并、rebase 弹层不传 `bound`，行为不变，用它们现有的测试确认。
- 展开/收起只切换显示。删除整个标签时只移除引用，之后改输入框只更新会话字段；撤销删除经已有的 `restoreTag` 恢复标签，恢复后取表单当时的 Goal 补一次 `setTagValue`。展开后清空值，标签还在，范围是空的，表单 Goal 同步变空。正文中用户写的 `Goal:` 是普通文字，发送时读取编辑器当时的全文。
- 规划开关目前在空草稿和规划提示词之间切换；设计有 Claude 带 skill、普通页面规范两种草稿，两处都靠全文相等判断用户有没有改过（`switchedPlanningDraft`、`switchedDesignDraft`），加了 Goal 段之后全文永远不等。在 `lib/new-session.ts` 加一个纯函数把草稿拆成模板正文和 Goal 段：Goal 标签还在、它前面紧挨着原样的分隔和 `Goal: `、后面没有别的文字时拆得开，否则算用户改过。判断和替换都只对模板正文做，Goal 段原样接回；换模板前的防丢稿确认（`draftEdited`）同样只比模板正文、Name 和用户输入过的 Goal。切换时只替换仍由模板控制的正文，维护 Goal 和用户已有编辑。选择另一个模板沿用现有的防丢稿确认，区分预填目标与用户已输入的目标。刷新恢复保存模板身份、Goal、全文、标签位置及展开状态；用户已删除标签的草稿恢复成删后的样子；旧草稿保住原文，提示补填 Goal，再由用户确认最终全文。
- 快捷返工的 `problems` 输入、`reworkForm` 推导 title 和在 `Problems:` 后补写的逻辑合并到新流程。简版有可见默认 Goal，可改后直接开始，也可展开检查全文。内置提示词的改动见下一节。

### 内置提示词的措辞

五段内置提示词各加同一句话，放在 `packages/prompts/src/defaults/template.ts` 的一个常量里，逐字相同：

```text
If this message ends with a paragraph starting with `Goal:`, the user wrote it for this session and it sets the scope: do what it asks, no more. The issue description, plan and earlier materials are then background.
```

| 提示词 | 这句话放在哪 | 其他改动 |
|---|---|---|
| 规划 `defaults/planning.ts` | 第一行之后 | 无 |
| 设计 `defaults/design.ts` | 第一行之后，`{{pageFormat}}` 之前 | 无。「2–3 comparable design alternatives」留作没有 Goal 或 Goal 没说数量时的默认 |
| 返工 `defaults/rework.ts` | 第一行之后 | 第 2 步改写，去掉结尾的空行和 `Problems:`，见下 |
| 验证 `defaults/verification.ts` | 四条范围规则那一行之后，第 1 步之前 | 无 |
| Code Review `defaults/review.ts` | 第 1 步之前 | 无 |

返工第 2 步的第一行，改前：

```text
2. Read the problems written at the end of this message, and the report of the latest verification below, if there is one. If nothing is written after `Problems:`, work out the problems yourself from the latest verification (`vibench submission verification`: its verdict, conclusion, items left for the user to confirm, report and evidence) and the Reporter's conclusion on {{mainSessionName}} (`vibench session <n>`).
```

改后：

```text
2. Read the goal at the end of this message, and the report of the latest verification below, if there is one. Where the goal does not name the problems, work them out yourself from the latest verification (`vibench submission verification`: its verdict, conclusion, items left for the user to confirm, report and evidence) and the Reporter's conclusion on {{mainSessionName}} (`vibench session <n>`).
```

- 规划和设计的默认文字同时是初始会话的首条消息，验证和 Code Review 的同时是自动接力的首条消息。这四处没有 Goal 段，新加的那句是条件句，不改变它们的任务；它们的快照各多这一行。
- 用户删掉 Goal 标签后，返工的第 2 步读不到 Goal，按后半句自己判断，和现在不填 `Problems:` 一样。
- 账号保存过的提示词和自建模板保持原文，不补这句话。保存过的返工提示词若还以 `Problems:` 结尾，Goal 段会接在它后面；提示词页的「恢复默认」能换成新文字。
- 同一个提交里更新 `apps/server/test/fixtures/agent-messages/` 的快照和 `kb/docs/agent-messages.md`。不向模板语言加入 Goal 变量。

### 存储、命名与读取

- 在 `apps/server/src/db/schema.ts` 的 sessions 增加可空 Goal，以及手动创建时的模板身份（稳定 id，模板删除后仍能辨认本条历史）。`goal` 保存用户输入，包括默认值；`prompt` 继续保存所发全文，有标签时其值与会话 Goal 一致，用户主动移除引用时仍保留独立 Goal。Server 收到的是 Goal 和全文两个独立字段，不知道标签在哪，两者一致只由 Web 的表单保证；Server 只校验 Goal 非空白、不超过 2000 个字符。历史行保持空值，Title 列保留。按 `apps/server/AGENTS.md`「迁移」在拷贝上生成、检查和演练，核对历史消息、Title、队列和行数。
- 更新 `packages/http/src/sessions.ts` 的会话视图和 `CreateSessionInput`、`apps/server/src/http/schemas.ts` 的校验、`domain/session-view.ts` 的映射。新建请求带 Goal、模板身份、最终 prompt，可省略 name；弃用创建请求中的 Title。更新 API 版本、`apps/server/src/http/api-contract.ts` 与指纹。Dispatcher 已收最终字符串，此功能沿用现有启动协议。
- 自动命名在 Server 做。内置基名用 `planning/design/rework/verification/review`，空白用 `manual`，自建模板沿用配置的 `sessionName`。同一 Issue 按模板类型计数，包括已手动命名的同类型会话；初始设计、规划和同类自动验证、Review 也能由既有 source/purpose 识别。老数据不能可靠识别模板时只把真实占用名纳入避让，不猜历史用途。以类型计数作为起点，跳过已占候选；生成后缀时为 24 字上限留位。显式手填仍按现有校验，保留已有允许手填重名的语义。
- 自动接力的验证和 Code Review 改用同一个命名函数。`service.ts` 的接力入口现在把名字写死成 `VERIFICATION_SESSION_NAME` 和 `'review'`，改成在 `prepareAppend` 的事务里取名，基名不变。会话的种类一直按 `source` 认，没有代码按名字判断，改名不影响行为。已有的会话不改名：一个 Issue 已有两条同名的 `verification` 时，下一条按条数取 `verification-2`。执行、合并、rebase 仍用固定的名字。
- `domain/sessions/service.ts` 的同 Issue 操作串行化和 `prepareAppend` 事务是命名、写快照的边界。排队时保存 Goal、最终消息、模板身份、命名基名和手填名，队列展示可预告待生成名；实际创建时再核对占用，恢复入队操作不重新渲染草稿。升级前已入队的旧请求沿用已有 Name 和原文。历史会话重试、恢复复用自身快照，绝不多加一个目标段或重新编号。
- 标题的回退只有一条规则，Web 和 Agent 端相同：有 Title 用 Title；否则有 Goal 就取它的前 100 个字符（`blocks/session-note.ts` 现有的 `LINE_LIMIT`），超出加 `…`，其中的换行显示成空格，因为会话说明里「前面的会话」是每条一行；两者都没有才用首条消息首个非空行。Web 改 `lib/session-card.ts` 的 `sessionTitle`、`features/workbench/use-session-title.ts`，有 Goal 就无需为标题再请求首条消息；检查列表、详情、手机和桌面。Agent 端改 `packages/prompts/src/blocks/session-note.ts` 的 `shownTitle`，给 `blocks/facts.ts` 的 `SessionFacts`、`EarlierSession` 和 `sessions/system.ts` 的会话输入加上 Goal，`domain/prompt-inputs.ts` 取值；这样历次会话的列表、`blocks/requester.ts` 的 `requesterTitle`、模板变量 `mainSessionTitle`、Reporter 和 `domain/agent-api.ts` 给 CLI 的标题都跟着变。新建入口停止生成 Title；已有标题的历史读取和创建后的独立改标题接口沿用兼容行为。存储和首条消息里的 Goal 保留完整输入。
- **Reporter 依据 Goal 写 Title**。回报时没有 Title 才写入的规则不变（`domain/reports.ts` 的 `sessionTitle`）。Reporter 提示词 `packages/prompts/src/defaults/reporter.ts` 加变量 `sessionGoal`（完整的 Goal，没有时是 `None.`），在 `Session:` 那一行之后加一行 `Session goal: {{sessionGoal}}`，并在讲 `--session-title` 的那一行里、「If true」之前加一句：

  ```text
  When the session goal is not None., write the title from the goal instead: keep what the user is after, shorter and clearer than the goal.
  ```

  「一行、最多 80 个字符、用会话回复的语言」这几条照旧。`sessions/reporter.ts` 的 `ReportedSession` 和 `domain/prompt-inputs.ts` 的 `reporterInput` 带上 Goal，`REPORTER_VARIABLES` 和示例值加上这个变量。保存过的 Reporter 提示词保持原文。

### 材料目录的取数与拼装

| 目录 | 取数口径 | 读详情 |
|---|---|---|
| 描述附件 | 本 Issue 的 attachment item，按添加顺序列名 | `issue`（含当前设备的路径或不可用原因） |
| Plan | 本 Issue 的 plan item，按版本号列全，状态沿用 `versionState`；每版是叶节点，不取 `filePath` | `plan` 看决定与批注，`plan show --version N` 读指定正文 |
| 产物 | 按真实 artifacts submission 逐批列序号、原始标题和这一批的文件数，不按当前同名产物合并。展开时每个文件带它在同名产物里的版本号（按 `fileId` 连到 `issue_item_versions`，和 `agentArtifact` 的连法一样） | `artifacts` 列各产物最新版，`artifact <name> --version N` 读展开时标出的那一版；这些命令的版本号属于文件，不是批次号 |
| 验证、Code Review | 各按本类型的提交序号，标记验证结论及已失效状态，列实有报告、验证方案（role `verification_plan`，只有旧的验证有）和证据份数 | `submission verification --number N` 或 `submission review --number N` |

Server 以 `domain/issue-items.ts`、`domain/submissions.ts` 和 `db/schema.ts` 中的关联、顺序和文件角色为准。共用按 Issue 取树的读入口。折叠模式聚合数量；展开时批量读附件名、每批产物的实际提交文件名，以及验证和 Review 的报告、验证方案、证据文件名。plan 的各版在折叠和展开时都只是一行：`filePath` 是 Agent 当时写 plan 的文件，同一份 plan 的各版常共用一个路径（live 上 10 份多版本的 plan 有 8 份如此），文件里是最后一次改动的内容，不代表那一版，所以不列；正文用 `plan show --version N` 读。只取所选类型，各组在同一读快照内生成。不读文件字节、不触发设备投递。历史产物缺提交关联时单列，保留真实版本；标题或文件名中的控制字符单行转义。

`renderIssueTree` 在 `packages/prompts/src/index.ts` 导出，统一类别顺序、分组计数、树枝、叶节点与空态。默认显示所有非空类型，按版本或批次从早到晚，折叠最末层；`--full` 展开该批全部文件，保持提交内位置。类型过滤保留 Issue 根节点。设备专属 CLI 路径、命令指引放在树块之外；注入和 CLI 的树可按同一组元数据逐字比较。保留 `blocks/cli-usage.ts` 中按权限提供的 plan 修订说明。

树经新变量 `issueMaterials` 进会话说明：`SessionNoteInput` 加材料元数据，`composeSessionNote` 把 `renderIssueTree` 的结果填进去，还没有材料时是一行说明。`defaults/session-note.ts` 的默认文字在「前面的会话」那一段之后、`{{cliUsage}}` 之前加一句引导和这个变量，引导句说明这是会话创建时的材料目录、只用来发现、按任务需要去读；`SESSION_NOTE_VARIABLES` 和示例值同步。它和 `{{cliUsage}}` 是两个变量，CLI 不可用时树照样在。会话说明没有必需变量，保存过的自定义说明不会自动得到树，提示词页的变量表里能看到新变量。

### CLI 入口

- 在 `packages/http/src/agent.ts` 声明结构化目录返回类型。在 `apps/server/src/http/agent.ts` 已有的当前 Issue 和按序号两种前缀下增加只读 `GET …/tree`，沿用 `target(c)` 的项目作用域，接受展开参数和单个类型过滤。文本与 JSON 使用同一份过滤后的结构化结果。
- 在 `apps/cli/src/args.ts`、`main.ts` 增加 `tree [--full] [--type attachment|plan|artifact|verification|review]`。支持现有 `--issue N`、客户端项目选择和 `--json`。会话内默认当前 Issue；会话外按现有读命令规则指定 Issue。未知类型或缺值返回用法错误，旧 Server 缺少路由时给出现有版本提示。普通 `issue` 命令照常。
- 验证方案现在没有读命令：`agentSubmission` 只返回报告和证据。给 `packages/http/src/agent.ts` 的 `AgentSubmission` 加 `verificationPlan`（文件，没有时为 null），`domain/agent-api.ts` 按 role `verification_plan` 取，`apps/cli/src/render.ts` 的 `renderSubmission` 打印它的路径，`legacy.ts` 的 `fromRecord` 对旧 Server 填 null；读命令表里 `submission verification` 的说明加上它。
- 在 prompts 包的 `blocks/cli-usage.ts` 更新会话说明的查阅入口、读命令表和跨 Issue 用法，同步 CLI 的帮助与 `skill`。在 CLI 包编译后从二进制验证命令发现与参数解析。

### 实施步骤和验证

先做材料树（第 1 步），再做 Goal（第 2–5 步），最后两步收尾。材料树和 Goal 互不依赖，交集只有会话说明的快照。第 1 步做完单独提交，可以先于 Goal 发布：它只新增读接口、CLI 命令和会话说明的变量，不动表结构。要不要中途单独发布，到时按 Goal 的进度定；发布会结束 live 上的会话，先问用户。

- [x] 对验收 5–6 先写目录样本：两版 plan、同名文件分属两批产物、带验证方案及多份证据的旧验证、缺报告的历史验证、已失效验证、Review 和附件。`apps/server/test/session-note.test.ts`、`test/agent-messages/system.test.ts` 及 prompts 的系统说明测试覆盖空态、CLI 不可用、写了和没写 `{{issueMaterials}}` 的自定义说明、旧会话重试快照及 Reporter 边界。plan 各版在折叠和 `--full` 下都是一行，不出现文件路径。`--full` 里产物文件的版本号要能原样交给 `artifact <name> --version N` 读到那一版；`submission verification` 返回验证方案，旧 Server 没有这个字段时 CLI 照常显示其余内容。`apps/cli/test/reads.test.ts` 和参数测试覆盖默认、完全展开、每种过滤、过滤加展开、指定其他 Issue、客户端读取、无权限、非法值和旧 Server。对同一份真实 Server 数据逐字比较 CLI 默认文本与注入树块；另用固定期望断言批次顺序、叶文件名及数量。增加一批后，核对 CLI 为实时结果、旧会话仍是原快照。单独发布时，下面走查里树的部分（新开空白会话看目录、`tree` 的几种用法）提前到这一步做完。
- [x] 对验收 1–3 先写行为用例。覆盖 `apps/web/test/new-session.test.ts`、`prompt-draft.test.ts` 及编辑器既有交互：正文也写着 `Goal:`、两处编辑同一个值、展开/收起、清空值与删除整个标签、删除后修改输入框、撤销/重做、草稿恢复和切设计 skill。另验快捷返工展开、普通返工无默认、多行与字面量 `{{…}}`、超过 2000 个字符被拒。`apps/web/test/prompt-tags.test.ts` 覆盖 `setTagValue`：收起的 Goal 标签改值后仍收起且没被删掉，空值改成有值，这类事务不进撤销记录，删除后撤销再补值；合并、rebase 弹层不传 `bound` 时的现有用例不改就通过。规划开关和设计 skill 在填了 Goal 之后仍跟着切换，改过模板正文或删了标签后不再跟。
- [x] 改内置提示词的措辞：prompts 包的测试覆盖五段默认文字里的那句话和返工的新第 2 步，Reporter 的 `sessionGoal` 有值和为 `None.` 两种；在 `apps/server` 里 `pnpm test test/agent-messages -u` 更新快照，核对 diff 只有计划内的几行（初始规划、初始设计、自动验证、自动 Code Review 各多一行，返工少了 `Problems:`，Reporter 多一行和一句）。
- [x] 对验收 4 先写 Server 用例，再做迁移、请求契约、事务与展示。覆盖初始设计后手动设计、前一条手填别名、撞名、24 字基名、不同 Issue、排队恢复、重试和旧队列 payload；自动验证和手动验证交替着开时连续编号，已有两条同名 `verification` 的 Issue 下一条是 `verification-2`，Code Review 同样，执行、合并、rebase 的名字不变。对有 Title 且有 Goal、只有 Goal、都没有的会话，核对 Web 和 CLI 展示以及实际首条消息；Goal 超过 100 个字符或带换行时，会话说明里「前面的会话」和 CLI 的会话列表仍是每条一行。有 Goal、没有 Title 的会话回报带 `--session-title` 时写入 Title，之后各处显示 Title。
- [x] 实现表单和末段组装，接通两个入口与 Storybook 的 `fake-server/new-session.ts`、`fake-server/session-templates.ts`，同步开关切换、草稿恢复、报错和提交中状态。预览、时间线首条与 Agent 原生记录应逐字一致。
- [x] 对照 `kb/docs/verification-steps.md` 的「规划模板」「设计模板：开工后再出设计稿」「手动验证与 Code Review 模板走查」更新步骤。用 `pnpm stack` 对真实 Claude 走一个已有 plan 和两批产物的 Issue：新建设计只指定手机筛选，改正文再改 Goal，核对最终预览、时间线和 transcript；新开空白查看上次产物目录，并用 `tree` 比较默认树、用 `tree --type artifact --full` 核对两批文件；从快捷返工展开再提交；检查生成名、标题和恢复快照。设计那条的 Goal 写明「两种布局」，看 Agent 交的是两种；它第一回合结束后，看 Reporter 写的 Title 是不是依据 Goal、比 Goal 短。用 Issue 页和 Workbench 的故事检查窄屏与桌面布局。按仓库规则安排验收与资源清理。
- [x] 同步 `kb/docs/agent-messages.md`、`server-api.md`、`glossary.md`、`web/workbench.md`、CLI 读命令文档及相关模块说明；替换 `kb/next-up.md` 里仍按旧 Title 和 `Problems:` 验收快捷返工的步骤。按可靠性清单核对真/假 Server、手机/桌面、草稿恢复和启动失败；根目录最终运行一次 `pnpm test --changed`、`pnpm typecheck` 以及受影响核心页面的故事检查。记录相应的 Verified 尾注。

> 2026-11-23 全部完成到 `1d0700b8`：材料树 `314bffcd`…`e0503b45`，Goal 后端 `b1d08c55`…`97554c1a`，Web `6d958457`…`1d0700b8`（含 `d7e5fed8` 对 `@codemirror/commands` 6.11.1 的补丁）。`pnpm stack` 走查通过；多版 plan 与产物 `vN`、长 Goal 列表一行、旧会话重试快照、真机组字只由单元测试守着，发布后在 live 看，见 `kb/next-up.md`。
