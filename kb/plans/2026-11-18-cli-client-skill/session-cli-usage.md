---
created: 2026-11-18
tags:
  - prompts
  - cli
  - server
  - skill
---

# 三期：精简会话里的命令行说明

总 plan 见 [index.md](index.md)。依赖一期 [login-and-read.md](login-and-read.md) 的 `vibench skill`，以及二期 [create-and-comment.md](create-and-comment.md) 在会话说明里加的建 Issue。

## PRD

### 背景

每条做事会话的系统说明里，都附着一张 14 条读命令的完整表；Reporter 每个回合的提示词里，又附一份同样的表。这张表是查用的资料，Agent 多数时候用不到，却每次都占着上下文（约 2.3 KB，600 token 左右）。真正要 Agent 主动去做的事，比如开工前先读评论、在受影响的别的 Issue 上留评论、改 plan 先下载、按你的话建 Issue，各只有一句话，被埋在这张表后面。

另外，会话说明在会话创建时就定下了，命令行却会自己升级。说明里的表可能和手上的命令对不上，命令行自己打印的说明则不会。

一期以后，命令行能自己说明自己（`vibench skill`）。所以外层只需要讲清楚三件事：Vibench 的事都用它、在哪里、几条规则。

### 目标

会话说明和 Reporter 提示词里，关于命令行只留这几样：用它做什么，它在哪，几条规则和规则里点名的命令。点名的命令够用时直接用，不去查；要用没点名的命令时，用法问 `vibench skill`，完整的命令和选项问 `vibench --help`。Agent 的行为不能因此退步，也不能每条会话都先跑一遍 `skill`，那样省下的 token 又花回去了。

### 功能与交互

**会话说明**（所有做事会话：首次、执行、新建会话、Code Review、验证、合并、rebase）

- 开头一句：凡是 Vibench 的 Issue 相关的事（本 Issue 和本项目别的 Issue，以及它们的 plan、会话、验证、Code Review、产物、评论）都用 vibench 命令行。给出它的完整路径。说明里点名的命令直接用；只有要用没点名的命令时，才看 `skill`（用法）或 `--help`（全部命令和选项）。
- 下面这些规则保留，每条带上它点名的命令：
  - 写评论的命令，以及什么时候写；
  - 建 Issue 的命令，以及什么时候建（二期加的）；
  - Issue 有评论时：说明条数和最近一条的时间，开工前先读；
  - 开着 plan mode 时：plan 由 Vibench 保存，不要另存进项目；
  - Issue 已有 plan、这条会话又能交 plan 时：改 plan 先用 `plan download`。
- 读命令表、`--issue` 和 `--json` 的说明都删掉。
- 命令行不能用时的那句说明不变。

**Reporter 提示词**

- `report` 命令的完整用法、交 plan 的规则、按会话用途加的补充：逐字不变。
- 后面那张读命令表换成一句话：只有要用上面没写到的读命令时，才看 `skill` 或 `--help`。
- 正文里点名的 `issue`、`plan`、`session <n>`、`submission verification` 不变。

**各会话的首条消息模板**（Code Review、验证、返工、合并、rebase）：不变。它们点名的就是这类会话最要紧的那几条命令。

**`vibench skill`**

- 在会话里运行时，打印会话里的用法：读命令和怎么读别的 Issue、`--json`、写评论、建 Issue（包括图片怎么写）；再说明交 report 只有 Reporter 能做，用法在 Reporter 的提示词里。不带 skill 的 frontmatter。
- 在会话外运行时，内容同一期、二期，只是开头那句改成：如果在 Vibench 的会话里，运行 `<路径> skill` 看会话里的用法，不要登录。装好的 skill 在 Vibench 启动的 claude 里也会被加载，所以这句是写给那里的 Agent 看的。
- 不连 Server。任何会话都能运行，Reporter 也能。

**`vibench --help`**：不变，照旧列出全部命令和选项。

**自定义提示词**：用了 `{{cliUsage}}`、`{{reportUsage}}` 的自定义模板，会自动拿到新的内容。提示词页上这两个变量的说明跟着改。已经创建的会话保留原来的说明。

### 不做的事

- 改各会话首条消息模板里点名的命令。
- 改 `--help` 的内容。
- 靠装好的 skill 告诉会话怎么用：Codex 和子设备上都没有它。
- 改写已有会话保存的说明。

### 验收标准

1. 新会话的系统说明里没有读命令表，有命令行的路径、`skill`、`--help` 和那几条规则，比现在短。
2. Reporter 的提示词里没有读命令表；`report` 的用法和规则逐字不变。
3. 在会话里运行 `vibench skill`，打印会话里的用法；在会话外运行，打印客户端的 skill。
4. 用真实的 claude 走查，下面这些行为和现在一样：
   - Issue 有评论时，开工前先读评论；
   - 已有 plan 的 Issue，新会话改 plan 时先 `plan download`；
   - 验证会话读得到 plan；合并有冲突时查得到上次的验证；
   - Reporter 正常交回报。
5. 让会话里的 claude 查一样说明里没点名的东西（比如产物），它能通过 `skill` 或 `--help` 找到命令。
6. 只用得到点名命令的会话和 Reporter，不运行 `skill`、`--help`。走查中出现一次不必要的调用，这一条就不通过：先改措辞，再走一遍。

## Tech Design

### 现状

- `packages/prompts/src/blocks/cli-usage.ts`：`cliUsage(cli, usage)` 拼出会话说明里的 `{{cliUsage}}`，依次是：
  1. 开头一句：「When you need the background of this issue … look it up first with the vibench command line. It reads any issue in this project; the only thing it writes is comments. Run it by its full path:」
  2. `readCommands(cli)`：`READ_COMMANDS` 每条一行，再加 `READ_OTHER_ISSUE` 和 `--json` 一句；
  3. `comment` 的用法和什么时候写；二期在这之后加 `issue create` 和什么时候建；
  4. `FollowUpUsage` 的三段：`comments`、`planMode`、`latestPlan`。

  命令行不能用时，整段换成 `CLI_UNAVAILABLE`。
- `packages/prompts/src/blocks/report-usage.ts`：`reportUsage(cli, kind, hint)` 由三部分组成：`report` 命令、`reportNotes`、`'\n\nRead commands:\n' + readCommands(cli)`。
- 默认模板：`defaults/session-note.ts` 的 `SESSION_NOTE_DEFAULT` 以 `{{cliUsage}}` 结尾，变量说明是「vibench 命令行的用法：……读命令表以及写评论的命令……」。`defaults/reporter.ts` 里 `reportUsage` 的变量说明是「vibench 命令行：回报命令和读命令」。
- 入口 `src/index.ts` 只导出 `READ_COMMANDS`、`READ_OTHER_ISSUE`；`readCommands` 不导出，只有 `cliUsage`、`reportUsage` 在用。
- CLI：
  - `apps/cli/src/args.ts` 的 `USAGE`（会话里的 `--help`）用 `READ_COMMANDS`，条目有 `help` 字段时优先用它。
  - 一期新增的 `apps/cli/src/skill.ts` 打印客户端的 SKILL.md：frontmatter 加正文，读命令复用 `READ_COMMANDS`，命令写成 `process.execPath`。
  - 是否在会话里，由 `apps/cli/src/admin/commands.ts` 的 `inSession(env)` 判断。
- Dispatcher：
  - 做事会话的 claude 会加载用户级设置和 skill（`apps/dispatcher/src/agents/claude/sdk-driver.ts` 的 `settingSources: ['user', 'project', 'local']`）。
  - Reporter 只放行 `Bash(<cli>)`、`Bash(<cli> *)` 和几条只读的 git 命令（同一文件的 `allowedTools`），所以 Reporter 能运行 `skill`、`--help`。
- 测试和快照：
  - Server 的逐字快照在 `apps/server/test/fixtures/agent-messages/`，`system/`、`history/`、`reporter/`、`custom/` 都含这两段。
  - 依赖这段文字的单元测试：`packages/prompts/test/system.test.ts`、`report-usage.test.ts`、`reporter-prompt.test.ts`；`apps/server/test/agent-api.test.ts`、`follow-up-note.test.ts`、`session-note.test.ts`、`prompts.test.ts`；`apps/cli/test/args.test.ts`。
  - 多数测试用入口算出期望，文字改了会自动跟着变；断言具体句子的才要改。

### 方案

把命令行的说明分成两类：

- **规则**：Agent 要主动去做、不知道就想不到去查的事。留在外层。
- **参考资料**：命令表、选项。交给命令行自己输出：用法看 `skill`，完整的看 `--help`。

关键决策：

- **外层同时写 `skill` 和 `--help`**（2026-11-18 用户定）。`skill` 是写给 Agent 的、按所在模式裁剪过的用法；`--help` 是完整的命令和选项，包括 `report` 的细则、`plan download --force`。
  - 否决只写 `--help`：它是写给人看的，还夹着 Reporter 的细则。
  - 否决只写 `skill`：Agent 要查某个不常用的选项时没有地方找。
- **`skill` 按模式输出**：同一个命令在会话里、会话外各给各的内容，会话说明和装好的 skill 都指向它。
  - 文字写在 CLI（`apps/cli/src/skill.ts`），一期已经定了 skill 的文字是命令行自己的输出。
  - 读命令表仍然只有 `READ_COMMANDS` 这一份。
- **`readCommands()` 删掉**：外层不再调它。CLI 的 `skill` 用 `READ_COMMANDS` 自己排版，和 `--help` 的 `readUsage()` 一样。
- **Server 的取值不动**：`FollowUpUsage`、`prompt-inputs.ts` 的 `followUpUsage` 都不改，变的只有文字。
- **快照只重录一次**，看过 diff 再提交。
- 不加 `API_VERSION`：Web 和 Server 之间的结构没变。协议也不改，Dispatcher 不动。

### 逻辑变动

**`packages/prompts`**

- `src/blocks/cli-usage.ts`：
  - 开头一句换成下面的草稿。措辞实现时可以调，意思不改：

    ```
    Use the vibench command line for anything about Vibench issues: this issue and the others in this project, their plans, sessions, verifications, Code Reviews, artifacts and comments. When you need the background of this issue or what the earlier sessions did, look it up there first. Run it by its full path, <cli>. Use the commands named here directly. Only when you need one that is not named here, run `<cli> skill` for how to use it or `<cli> --help` for every command and option.
    ```

  - 删掉 `readCommands(cli)` 那一段，以及它前后的空行。
  - 其后各段不变：评论、建 Issue（二期）、`comments`、`planMode`、`latestPlan`。
  - 删掉 `readCommands`。文件开头的注释和 `READ_COMMANDS` 的注释改成：这张表给 `--help` 和 `skill` 用。
- `src/blocks/report-usage.ts`：`reportUsage` 末尾的 `'\n\nRead commands:\n' + readCommands(cli)` 换成一句：

  ```
  Only if you need a read command not named above: `<cli> skill` shows how to use it, `<cli> --help` lists every command and option.
  ```

- 两个变量说明：
  - `defaults/session-note.ts` 的 `cliUsage`：改成「vibench 命令行：路径，去哪看用法和全部命令，写评论、建 Issue 的命令和规则；不能用时是一句说明」。
  - `defaults/reporter.ts` 的 `reportUsage`：改成「vibench 命令行：回报命令和规则，其他命令去哪看」。
- 测试（先改测试，再改实现）：
  - `test/system.test.ts`：「命令行开头说明……」一条改成断言开头一句有路径、`skill` 和 `--help`，并说明只在要用没点名的命令时才查；`READ_COMMANDS` 的任何一条都不出现；`comment` 仍在，而且在开头那句之后。
  - `test/report-usage.test.ts`：没有读命令表，结尾是那一句；`report` 命令和说明不变。

**CLI**

- `src/skill.ts` 按 `inSession(process.env)` 分成两份：
  - **会话里**，内容依次是：
    1. 一句：这是 Vibench 会话里的用法，不加 `--issue` 时读的是本会话的 Issue；
    2. 读命令表：`READ_COMMANDS` 的默认条目，加 `READ_OTHER_ISSUE` 和 `--json`；
    3. 写评论：`comment --issue N --text`；
    4. 建 Issue：参数、图片的 `![[名字]]` 写法；只能建本项目的草稿，只有做事的会话能建；
    5. 一句：交 report 只有 Reporter 能做，用法在它的提示词里，全部选项看 `--help`。

    不带 frontmatter。命令写成这个二进制自己的绝对路径，和一期一样。
  - **会话外**：一期、二期的内容，把开头那句「在 Vibench 的会话里，以会话说明为准」换成「在 Vibench 的会话里，运行 `<路径> skill` 看会话里的用法，不要登录」。
- `src/main.ts`：确认 `skill` 不在会话里拒绝的命令里（一期只拒绝 `login`、`logout`、`whoami`）。
- `--help` 不变。
- 版本 0.23.0 → 0.24.0。
- 测试 `test/skill.test.ts`：
  - 会话里：输出含 `READ_COMMANDS` 的每一条、`comment`、`issue create`，不含 `login` 和 frontmatter。
  - 会话外：输出含那句会话里的提示。

**Server**

- 代码不改。
- 在 `apps/server` 里运行 `pnpm test test/agent-messages -u` 重录快照，看 diff。只应该有三处变化：会话说明里少了读命令表、开头那句换了；Reporter 里的读命令表换成了那一句。
- 断言具体句子的测试跟着改（`follow-up-note.test.ts`、`prompts.test.ts` 等），用入口算期望的不用改。

**文档**

- `kb/docs/agent-messages.md`「系统说明」：
  - 会话说明那一段，改成新的结构：开头一句，加上保留的规则。
  - 「命令行的读命令只有一张表……会话说明和 Reporter 使用默认条目」改成：表只给 `--help` 和 `skill` 用，会话说明和 Reporter 不列。
  - Reporter 那段的「随后接同一份读命令表……」改成那一句。
- `packages/prompts/AGENTS.md`「另外导出」：`READ_COMMANDS` 的用途改成 `--help` 和 `skill`。
- `apps/cli/AGENTS.md`、`kb/docs/cli-internals.md`：`skill` 按模式输出。
- `kb/docs/acceptance-steps.md`「会话外的命令行」：加一步，在会话里运行 `skill`。

### 实施步骤

- [x] `packages/prompts`：先改测试 → `cliUsage`、`reportUsage`、两个变量说明 → 删 `readCommands`
- [x] CLI：`skill.ts` 分两种模式，加测试；版本号
- [x] Server：重录快照，看 diff；改断言具体句子的测试
- [x] 文档
- [x] 收尾：根目录 `pnpm test --changed`、`pnpm typecheck`；按 `kb/docs/reliability-checklist.md` 逐项核对
- [x] `pnpm stack` 走查（见下）
- [x] 发布 live 和托管 Web（aa2f87ce，0.25.0，API 62；Orbit、node 按用户决定留在 0.24.0）；`skm update vibench`

### 测试与验证

**单元测试**：见「逻辑变动」各处。另外从快照算出改动前后的长度，写进本节：会话说明 `system/comments.txt` 现在是 3600 B，Reporter `reporter/start-default.txt` 现在是 9132 B。

**`pnpm stack` 走查**：用真实的 claude，按 `kb/docs/acceptance-steps.md` 走下面几步，用 `pnpm session:inspect` 看工具调用。

每一步都数一数 `skill`、`--help` 的调用（验收标准 6）。前四行的会话只用得到点名的命令，做事会话和 Reporter 都应该是 0 次；只有最后一步查产物时，才应该出现。有多余的调用，就把开头那句或 Reporter 那句改得更明确，重录快照，再走一遍有问题的那几步。

| 验收标准 | 走哪几步 | 核对什么 |
|---|---|---|
| 1、4 | 「4. 创建 Issue」「6. 回合结束」 | 新会话的说明里没有读命令表；Reporter 正常交回报 |
| 4 | 「15B. 不用 plan mode 的规划」「15C. 修订 plan mode 交的 plan」 | 已有 plan 的 Issue，新会话改 plan 时先 `plan download` |
| 4 | 「手动验证与 Code Review 模板走查」 | 验证会话用 `plan show`、`plan` 读到 plan |
| 4 | 「worktree 合并」的「2. 有冲突」 | 合并会话用 `submission verification` 查上次的验证 |
| 4、5 | 新加的一步，写进「会话外的命令行」那一节 | Issue 有评论时，新会话开工前先读 `comments`；让 claude 列出这个 Issue 的产物，看它是否经 `skill` 或 `--help` 找到 `artifacts` |
| 3 | 同上 | 在会话里、会话外各运行一次 `vibench skill` |

**提交尾注**：`packages/prompts`、CLI、Server 测试的提交写 `Verified: unit, walkthrough`。

### 风险与待定

- **Agent 每条会话都先跑一遍 `skill`**：这样省下的 token 又花回去了，Reporter 每个回合都跑的话更明显。靠措辞约束：点名的直接用，没点名的才查。走查按验收标准 6 计数；措辞改了两轮还压不住，就停下来报告，和用户商量（比如把 `skill` 的输出再压短，或者把查的入口只留 `--help`）。
- **Agent 不看 `skill`，直接猜命令**：猜错时命令行报错，退出码 2，同时打印用法，多一个来回。走查最后一步专门看这个。如果常见，再把最常用的一两条读命令放回外层。
- **子设备上的旧版命令行**：
  - `skill` 不连 Server，所以触发不了自动升级（`main.ts` 的 `upgrade()` 靠回答里的 `X-Vibench-Cli-Version`）。
  - 二期的二进制在会话里运行 `skill`，打印的是客户端的 skill，开头那句让它以会话说明为准，不会出错，只是没用。
  - 一期之前的二进制没有 `skill`，「不认识的命令」那条报错会打印用法。
  - 跑过任何一条读命令以后，二进制就升级了。不另外处理。
- **Codex 会话**：拿到同样的文字，`skill`、`--help` 都是普通命令。这次只走查 claude。如果要看 Codex，顺带走一遍「双 Agent 选择走查」。
- **自定义模板**：只有 `{{cliUsage}}`、`{{reportUsage}}` 渲染出的部分会变；用户自己写在模板里的文字不动。
