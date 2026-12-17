---
created: 2026-09-29
tags:
  - m2
  - question-card
  - web
  - server
  - storybook
  - plan
---

# 任务说明：提问卡片，在 Issue 页上回答 claude 的提问

> 执行者：两个 agent 同时在当前 checkout 的 master 上工作，不开 worktree，不开分支。
> - `question-card-web`：Web 的卡片、故事、接进 Issue 页，最后的验收走查。
> - `question-card-server`：Server 的回答接口，以及对着真实 claude 的测试（Dispatcher 的驱动测试、`apps/e2e`）。
>
> 写这份说明的是负责统筹的会话。标明"用户决定"的是用户定的，其余是我定的；你有依据认为我定错了，照你认为对的做，并在会话总结里写明。
>
> 开始前阅读：`AGENTS.md`；`kb/notes/2026-09-29-ask-user-question-answer-format.md`（全文，回传规则由它推出）；PRD（`kb/plans/2026-09-28-mvp-prd.md`）5.4、5.5。
> - Web 另读：`apps/web/README.md`、`kb/docs/storybook.md`、`apps/web/DESIGN.md`、`apps/server/README.md`「会话」。
> - Server 另读：`apps/server/README.md`、`kb/docs/dispatcher-protocol.md`、`kb/docs/claude-code-behavior.md`（E 组和第 2–4 节）；写驱动测试前读 `apps/dispatcher/AGENTS.md`，写联调场景前读 `apps/e2e/README.md`。

## 背景

M1 只把 claude 的提问显示成只读的列表，用户不能回答，claude 就一直等着（`kb/known-issues.md`「claude 提问或请求退出 plan mode 时，用户无法回答」）。用户在 live 上用 plan mode 时卡在了这里。

协议的 `session.answer` 和 Dispatcher 的转交在 M1 就做好了，缺的是 Server 的回答接口和 Web 上能操作的卡片。

提问（`AskUserQuestion`）在 plan mode 里最常见，但普通会话里也会有，卡片对所有会话都一样。

## 目标

用户在 Issue 页上直接回答 claude 的提问：点选选项；不用给出的选项，自己输入答案；只答一部分；在卡片最下方写一段整体想法。提交后 claude 收到并继续。

## 已经定下的事

| 问题 | 决定 | 谁定的 |
|---|---|---|
| 范围 | 只做提问卡片。批准或驳回 plan（`ExitPlanMode`）、收件箱、通知、Side Agent 的补充内容都不在这次 | 用户 |
| 顺序 | 先在 Storybook 里做出卡片，用户确认样式后再接进 Issue 页 | 用户 |
| 测试数据 | 用真实会话里的提问固化下来 | 用户 |
| 交互 | 可以点选选项；每题都有"自己输入"；可以只答一部分；卡片最下方有整体想法的输入框 | 用户 |
| 写了整体想法时怎么交给 claude | 一步完成：驳回这次提问，驳回理由里是整体想法原文加上各题的回答，claude 在同一个回合里回应。没有照搬终端 "Chat about this" 的两步做法（先驳回、再发消息），理由见调研笔记 | 用户 |
| 在哪里做、几个人做 | master 上两个 agent 同时做 | 用户 |
| 没写整体想法时 | 照终端的 Submit：同意这次提问，`answers` 里只放答了的题 | 我（与终端一致） |
| 谁把用户的选择变成发给 claude 的内容 | Server。Web 只提交用户选了什么、写了什么 | 我（业务逻辑都放在 Server） |
| 协议 | 不改。现有的 `session.answer` 已经够用 | 我 |
| 每题的补充说明（Claude Code 的 `annotations.notes`） | 这次不做 | 我（用户列的几项里没有；PRD 5.5 有，之后加） |

## 两边共同遵守的约定

两个 agent 同时开工，Web 先对着假 Server 做。所以接口和规则在这里定死，要改先告诉统筹会话。

### 回答接口

`POST /api/sessions/:sessionId/requests/:requestId/answer`

```ts
// 请求
{
  answers: Array<{
    question: number;   // 题目在 input.questions 里的下标
    labels: string[];   // 选中的选项的 label
    custom?: string;    // 用户自己输入的答案
  }>;                   // 只放答了的题
  comment?: string;     // 卡片最下方的整体想法
}
// 响应：200 { item }，更新后的 request 条目
```

- 单选题的 `labels` 和 `custom` 合起来只能有一个；多选题可以选多个，另外还可以有一个自己输入的答案。`labels` 只能是这一题选项里有的。
- 同一题不能出现两次，下标不能越界。至少答了一题或写了 `comment`。
- `custom`、`comment` 不能只有空白，判断规则与现有的相同（`apps/server/README.md`「约定」）。通过的内容原样保存、原样发送，不裁剪首尾空白。
- 长度：每题的答案和 `comment` 各不超过 8192 个字符，合计不超过 32768。这是 Claude Code 2.1.283 能接受的上限，超过时它会拒收；Server 先挡住，给出看得懂的错误。
- 错误：
  - 会话或请求不存在：404 `not_found`；
  - 不是 `AskUserQuestion`：400 `invalid_request`；
  - 请求已回答或已作废：409 `request_not_pending`（新增的 code，写进 README 的错误表）；
  - 会话的进程不在了、Dispatcher 离线、命令超时等：沿用现有的 code。

  失败时条目仍然是等待中，用户可以再提交一次。
- 同一个请求同时提交两次，只有一次发给 Dispatcher，另一次返回 409。

### 发给 claude 的内容

Server 按请求原来的 `input` 和用户的回答生成 `session.answer` 的 `decision`。

**没写 `comment`**：`{ behavior: 'allow', updatedInput: { ...input, answers } }`。

- `input` 原样带回，一个字段都不改（Claude Code 会检查）。
- `answers` 的键是问题原文，只放答了的题。
  - 单选：选项的 label，或者自己输入的原文。
  - 多选：字符串数组，选中的 label 按选项顺序排，自己输入的放最后；连接由 Claude Code 自己做。
  - **实现时改了（question-card-server，2026-09-29）**：多选题发的是一个字符串，不是数组。对着真实 claude 实测，数组到了 claude 那里是只用 `,` 连起来的（`单元测试,类型检查`），Claude Code 并没有按调研笔记说的那样连接。现在由 Server 连接：label 按选项顺序用 `", "` 连接，带 `", "` 或 `"` 的 label 写成 JSON 字符串（终端的格式），自己输入的放最后、原文不动。驳回理由里多选题的答案用的是同一个字符串。Web 提交的内容不受影响。依据见 `kb/docs/claude-code-behavior.md` 的 E16。

**写了 `comment`**：`{ behavior: 'deny', message }`。不带 `interrupt`，回合继续。`message` 按下面的模板生成：

```
The user doesn't want to proceed with this tool use. The tool use was rejected (eg. if it was a file edit, the new_string was NOT written to the file). To tell you how to proceed, the user said:
{comment 原文}

Questions asked:
- "{第 1 题原文}"
  Answer: {答案}
- "{第 2 题原文}"
  (No answer provided)
```

- 第一行照抄 Claude Code 2.1.283 拒绝工具时的原话。题目列表的格式照抄终端 Chat about this 的格式，每一题都列出来，没答的写 `(No answer provided)`。
- 单选题的答案是 label 或自己输入的原文；多选题用 `", "` 连接。
- 录下来的终端全文里还有 `The user wants to clarify…` 一段和最后的 `Note: …`，这两段不要。

两种情况下 claude 收到的文字，调研笔记里都写了。

### 请求条目

- `state` 增加 `answered`。回答成功后条目带上 `answer: { answers, comment? }`，也就是用户提交的内容，然后推送条目更新。
- 回答之后，这个请求不再是等待中，Issue 的显示回到"工作中"。Web 的 `awaitingAnswer`（`apps/web/src/lib/timeline.ts`）只看 `pending`，不用改。
- 不需要改表结构，条目存在 `session_items.data` 这个 JSON 字段里。如果发现需要迁移，先停下来问：live 的 Server 运行的就是这个工作区的代码。

### "原样发送"这条规则

AGENTS.md 现在写着"只有 PRD 5.2 规定的一处拼接"。这次多了一处：Server 把整体想法和各题的回答拼成驳回理由。用户写的内容（自己输入的答案、整体想法）在里面仍然是原文。PRD 5.5 已经按这次的决定改好。AGENTS.md 是两边都会读的共用文件，那一句由统筹会话在 Server 部分完成后改，你们不要动它。

## 测试数据

两份真实数据在 `tmp/2026-09-29-question-card/sources/`（`tmp/` 不进仓库），都带 `source` 字段，写明来自哪个会话记录。

| 文件 | 内容 | 用途 |
|---|---|---|
| `live-plan-mode-question.json` | dev 组里一个 plan mode 的 Issue 在规划时的提问（文件名里的 live 是写计划时认错了）：4 题，都是单选，每题有 `header`，选项的说明很长 | 卡片的故事和渲染断言，Web 的逻辑测试，Server 的 `allow` 测试 |
| `chat-about-this.json` | 用户在终端里的实验：3 题的提问、用户选了什么（第 1、2 题）、claude 实际收到的驳回全文 | Server 拼驳回理由的测试：同样的回答，我们的 `Questions asked:` 之后的每一行，要与录下来的全文里对应的行逐字相同 |

- 各模块把需要的那份拷进自己的目录（例如 `apps/web/src/storybook/data/`、`apps/server/test/fixtures/`），保留 `source` 字段。两份拷贝是有意的：各模块只改自己的目录，Web 也不依赖 `@vibench/protocol`。
- 真实数据里没有多选题。多选另外手写一份，文件名或 `source` 里写明是手写的。

## Web（`question-card-web`）

### W1：卡片和故事（先做，做完停下来等用户确认）

1. **先写逻辑的行为测试**（`apps/web/test/`，用真实数据），覆盖：
   - 从请求的 `input` 读出题目，形状不认识时要能分辨出来；
   - 卡片的填写状态变成接口的请求内容；
   - 能不能提交；
   - 已回答的条目怎么显示。

   逻辑放在 `src/lib/`。
2. **卡片**：
   - 每一题显示 `header`、问题原文、是否可多选。选项显示 label 和说明，可以点选。每题最后一项是"自己输入"，选中后出现输入框。
   - 卡片最下方是整体想法的输入框，旁边说明写了它会怎样：claude 会看到你的想法和已选的答案，这次提问不再按选项继续。文案你来定。
   - 提交按钮能看出这次会发出几题的回答。
   - 移动优先，390 宽下 4 题加很长的说明也要好读。样式按 `apps/web/DESIGN.md`，和时间线上其他条目协调。

   卡片直接调用接口：`src/lib/api/client.ts` 加上面约定的回答接口，假 Server（`src/storybook/fake-server.ts`）也实现它。这样"提交中""提交失败""提交后变成已回答"都能在故事里演出来。
3. **故事**：一种状态一个故事，每个都有 play 断言。界面的渲染测试就是这些断言，在 `pnpm test` 里运行，不另写。至少包括：

   | 状态 | 要断言的 |
   |---|---|
   | 未作答（真实数据） | 4 题都在，提交不可用 |
   | 答了一部分 | 提交可用；提交的请求内容只含答了的题 |
   | 选了"自己输入"并写了内容 | 请求内容里是原文，首尾空白和换行都在 |
   | 多选题（手写数据） | 可以选多个，再加一个自己输入的 |
   | 写了整体想法，也答了几题 | 说明文字出现；请求内容里两者都有 |
   | 提交中 | 按钮不可用，不能重复提交 |
   | 提交失败 | 显示原始错误（409 已作废、503 离线各一个）；填好的内容还在，可以再提交 |
   | 已回答 | 只读：选了什么、自己输入的、整体想法；没答的题标明未回答 |
   | 已作废 | 只读 |
   | 形状不认识 | 退回现在的只读显示，不出错 |

   新的故事组叫"会话/提问卡片"，写法见 `kb/docs/storybook.md`「加一个故事」。
4. **截图**：每个故事浅色、深色各一张，放在 `tmp/2026-09-29-question-card/w1/`。
5. **停下来汇报**：提交代码，然后在会话里汇报：故事列表、截图目录、设计上拿不准的地方。**用户确认样式之前不做 W2。**用户要改的地方改完，再汇报一次。

### W2：接进 Issue 页（用户确认样式之后）

1. 时间线上 `AskUserQuestion` 的请求改用卡片（`src/features/timeline/entries.tsx` 的 `RequestEntry`）。`ExitPlanMode` 保持现在的只读显示，"现在还只能查看"那段提示只留给它。
2. 假 Server：回答后条目变为已回答，claude 回一句，回合结束。规则照 Server agent 更新后的 `apps/server/README.md`。
3. `src/storybook/scenes.ts` 加上提问的新情况（已回答、回答后 claude 继续），时间线和 Issue 页的故事里用上。
4. Server 的接口完成后，在 dev 组里对着真实 claude 走一遍：建一个勾选 plan mode 的 Issue，让 claude 提问，然后分别试"点选并只答一部分""自己输入""写整体想法"。
5. 验收走查：按 `kb/docs/acceptance.md`，这次改了 Server 的会话逻辑，全部步骤都要走，用 `pnpm stack`。先在它的走查步骤里加一步"回答提问"（上面三种回答各一次，核对 claude 收到的原文），再按新的步骤走。记录放在 `tmp/2026-09-29-question-card/walkthrough/`。
6. 更新文档：`kb/docs/storybook.md`（故事的组、假 Server 能演出什么）；`apps/web/README.md` 需要时一并改。

## Server（`question-card-server`，与 W1 同时开始）

1. **先写行为测试**（`apps/server/test/`，用真实数据和现有的测试工具 `test/support/harness.ts`），覆盖：
   - `allow`：答了一部分、自己输入、多选（手写数据），`updatedInput` 与原输入逐字段相同，只多了 `answers`；
   - `deny`：用实验数据里的选择加一段带首尾空白的整体想法，`message` 符合模板；`Questions asked:` 之后的行与录下来的全文逐字相同；
   - 校验：上面约定里的每一种 400；
   - 状态：等待中变为已回答，并推送更新；已作废、已回答时返回 409；同时提交两次只发出一次；Dispatcher 离线或命令失败时条目仍是等待中。
2. **实现**：
   - 回答接口；
   - 生成 `decision` 的纯函数，单独一个模块，规则写在它的注释里；
   - 条目的 `answered` 状态和 `answer` 字段；
   - `apps/server/README.md`：接口表、`request` 条目的说明（去掉"M1 只能看"）、错误表。
3. **真实 claude 的测试**（`apps/dispatcher/test/sdk-driver.real.test.ts`，只加测试，不改 `src`）：让 claude 按提示词提一个两题的问题，其中一题可多选，然后分别：
   - 用 `allow` 回答：只答一部分，一题用自己输入的答案，多选的一题选两项。断言 claude 收到的工具结果全文。这段文字由 Claude Code 生成，不依赖模型怎么回答。
   - 用我们模板的 `deny` 回答。断言工具结果全文等于 `message`、`is_error` 为 true，之后回合继续：有 assistant 消息，再以 `success` 结束。

   在 `kb/docs/claude-code-behavior.md` 加新条目（接着现有编号），依据指向这些用例。第 2 节三组检查的说明、开头的数字一并更新。整组连续跑 3 次，输出存 `tmp/2026-09-29-question-card/driver/`。
4. **联调场景**（`apps/e2e`）：通过 Server 的 HTTP 接口回答提问，`allow`、`deny` 各一次。断言：
   - claude 继续，回合正常结束；
   - 条目变为已回答；
   - claude 的会话记录里，这次提问的工具结果与预期全文相同。

   `apps/e2e/README.md` 的场景表跟着改。
5. **`kb/known-issues.md`**：「claude 提问或请求退出 plan mode 时，用户无法回答」改写成只剩 plan 的部分。

W2 的第 4、5 步要等这里的第 2 步完成。完成后告诉统筹会话。

## 完成的标志

- 根目录 `pnpm test`、`pnpm typecheck` 通过。
- 卡片的每种状态都有故事和断言，截图在 `tmp/2026-09-29-question-card/`，用户确认过 W1 的样式。
- Server 的行为测试通过；真实 claude 的新用例连续 3 次通过；`pnpm e2e` 通过。
- 验收走查通过，记录在 `tmp/2026-09-29-question-card/walkthrough/`。
- 文档都已更新：`apps/server/README.md`、`apps/e2e/README.md`、`kb/docs/storybook.md`、`kb/docs/acceptance.md`、`kb/docs/claude-code-behavior.md`、`kb/known-issues.md`。`AGENTS.md`、`kb/next-up.md` 由统筹会话改。
- 各写一份会话总结：`私有归档·2026-09-29-question-card-web.md`、`私有归档·2026-09-29-question-card-server.md`。
- 没有留下进程和 agent-browser 会话（`mac-dev-cleanup`）；真实 claude 测试的会话记录没有留在 `~/.claude/projects`。

## 不做

- 批准、驳回 plan（`ExitPlanMode`）。下一个计划做。这次做完之后，plan mode 的 Issue 能回答完提问、走到 claude 请求退出 plan mode，然后仍会停在那里。
- 每题的补充说明、选项的 `preview`、带 `kind` 的扩展题型（`text`、`number`）。遇到带 `kind` 的输入，卡片退回只读显示。
- 被作废的提问改用发消息的方式回答（PRD 5.5 的模板消息）。
- 收件箱、通知、Side Agent、Session 上的 `waitingForUser`。

## 两个 agent 同时在 master 上工作

- 只改自己负责的目录和文件。提交时 `git add` 写具体路径，不要 `git add -A`、`git commit -a`；提交前看一眼 `git status`，不要带上对方的改动。
- 两边都会改 `kb/known-issues.md`：Server 改"无法回答"那一条，Web 只加自己发现的新条目。改之前重新读一遍文件。
- live 的 Server 运行的就是这个工作区的代码，崩溃重启时会用上没提交的改动。Server agent 不要让 `apps/server` 长时间停在跑不起来的状态。
- dev 组（4620、4621）是共用的。真实 claude 的测试和 `pnpm e2e` 用它们自己的临时环境，不碰 dev 组；要重启 dev 组的 dispatcher，先确认对方没在用。
- Storybook：本机 4610 的 `storybook` 组在运行就直接用；没有运行时在 `apps/web` 里 `pnpm storybook -p <空闲端口>`，不要为此启动或停止 process-compose。
- 只提交，不 push，不开分支。
- 不读 `.live/`，不 `pnpm live down`，不重启 live 的 dispatcher。

## 做完之后

- live 的 Server 下次重启时才会用上新代码。重启之前先问用户。`live-plan-mode-question.json` 的来源其实是 dev 组里的会话，不在 live 上。
- 下一个计划：批准和驳回 plan（PRD 5.6 的立即显示部分），批准时要带 `updatedPermissions`，还要把会话的 `planMode` 改为 false。

## 相关

- `kb/notes/2026-09-29-ask-user-question-answer-format.md`：Claude Code 怎样接收回答，终端两种操作的实测。
- PRD 5.4、5.5；`kb/docs/claude-code-behavior.md` 的 E1、E10、E12。
