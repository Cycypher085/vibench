---
created: 2026-12-23
tags:
  - dispatcher
  - process
  - safety
  - postmortem
---

# 会话里按名字结束进程时，只能停到本会话自己启动的（含 12-23 误停复盘，#178）

状态：用户 2026-12-23 批准（E:6165）。实施分两个 Task，都已完成并合进 master：T282（Claude 会话）、T283（Codex 和 Antigravity）。已上本机 live（Claude 和 Antigravity 随 5236c7882，Codex 随 b37b3d14e），2026-12-23 在 853b3d038 的真实会话里三家验收通过（T284，见「实施记录」第三步）。

## PRD

### 背景：12-23 01:30:59 发生了什么

2026-12-23 01:30:59，Coordinator「用户反馈和日常新功能开发」的 Worker linux-device-dev（Claude Opus 5.6）在开发主机上做 T78 时，一条写错的 `pkill` 给本机一批进程发了 SIGTERM。影响和恢复情况在 #178 和那边的 E:1544，这里只写「到底是怎样误停的」。下面每一条都对过会话原文、系统日志或本机实测，推断的地方单独标出。

**命令原文**（会话事件 #881，01:30:54 发出，是一条十行复合命令的最后一行）：

```
pkill -f 'bun src/main.ts' -n -u $(id -u) 2>/dev/null; lsof -nP -iTCP:62180 -sTCP:LISTEN | tail -1
```

它想做的事：重新编译后，停掉自己 `pnpm stack` 里最新启动的那个 Server（`bun src/main.ts`），好让它换上新程序。

**为什么停了一大片**：

1. macOS 的 `pkill` 读到第一个不是选项的参数就不再认选项，后面的全部当成匹配模式（`man pkill` 的用法是 `pkill [选项] pattern ...`，多个模式是「或」）。于是这条命令的模式是四个：`bun src/main.ts`、`-n`、`-u`、`501`。`-f` 又让它拿整条命令行来比，所以本机每一个命令行里含 `-n`、`-u` 或 `501` 的进程都中了。
2. 同样的写法在 Linux 上是对的（Linux 的 `pkill` 允许选项写在模式后面）。这条会话之前一个小时都在 Linux 测试机上操作。**推断**：它把 Linux 上的写法带到了 macOS；会话里没有它自己的说明。
3. `2>/dev/null` 丢掉了全部报错，命令又排在十行复合命令的末尾，发出前后都没有任何东西让它停一下。它是在 11 秒后从后续输出里自己发现的（#894），01:31:26 报给了 Router。

**为什么 Vibench 的 Claude 会话全中，用户终端里的 claude 没中**：Dispatcher 启动 claude 时带 `--replay-user-messages`，里面有 `-u`。用户在终端里开的 claude 命令行只有 `claude` 一个词，不含这些字样。今天 10:00 用只列出、不发信号的 `pgrep` 按同样的参数重现：匹配 89 个进程（86 个是本用户的），其中 18 个是 live Dispatcher 名下的 claude，14 个 shadcn MCP（名字里的 `-ui-`），其余是浏览器、聊天和笔记工具等桌面应用的辅助进程和几个后台常驻程序。单看各个模式：`-u` 87 个，`-n` 30 个，`501` 2 个，`bun src/main.ts` 0 个。

**为什么 live 的 Server、Dispatcher 和它自己没事**：`pkill` 默认不碰自己和自己的祖先进程。出事的 `pkill` 往上依次是它的 shell、它自己的 claude、live 的 Dispatcher、`vibench`、`Vibench.app`，这一串都被跳过。live 的 Server 命令行是 `vibench __server`，不含这些字样。这是运气，不是防护。

**就算选项顺序写对，这条命令也不该这样写**：「本用户最新的一个 `bun src/main.ts`」可能是 dev 的 Server，也可能是别的 Worker 的 stack。stack 自己有重启命令（`kb/docs/stack.md`）。

**出事前的信号**：同一条会话在 00:42 就在测试机上用过 `pkill -f`，把自己的 shell 杀了（它在 #183 里写了一句「分开重来」）；01:16、01:27 又在本机用 `pkill -f` 按命令行片段停 ssh 转发。没有任何东西拦它，也没有人看到。

### 背景：这不是一次偶然

- **按名字结束进程是普遍习惯**。live 设备库里 12-11 到 12-23 的 12 天：165 次命令调用里用了 `pkill` 或 `killall`（Claude 142 次、Codex 23 次，分属 88 条会话，涉及本机所有项目），另有约 19 次 `kill $(pgrep …)`、`… | xargs kill`。绝大多数是想停自己起的开发服务器、Storybook、ssh 转发、测试脚本。
- **其中不少范围本来就过宽**，只是没出事或者出了事没人知道：`pkill -f vite`（8 次以上，会停掉本机所有项目的 vite）、`pkill -f "pnpm dev"`、`pkill -f serve.py`、`pkill -x Terminal`。和这次同一种写法（选项写在模式后面）的只有这一次。
- **规则有，但只管到一半**。根 `AGENTS.md` 写的是 Dispatcher 和测试「不 `pkill` claude 或 codex」，出事的 Worker 上下文里有这一句，它也确实没有去停 claude。事后的补救只是它自己写的一条 Claude 项目记忆：Codex 会话读不到，别的项目读不到，已经开着的会话也不会重读。出事之后到今天 09:51，别的会话又用了 3 次 `pkill`。
- **没有机制**。会话按设计是全权限的，不弹确认。Claude Code 自带一个 `pkill` 的保护（只拦会停掉 claude 自己的模式），它靠读 `/proc`，在 macOS 上不生效。
- **同一个用户名下什么都有**：live 和 dev 的 Vibench、各 Coordinator 的会话、用户终端里的 claude 和 codex、用户自己的应用。系统层面没有任何隔离。

### 目标

Vibench 启动的会话里，`pkill`、`killall` 只能结束本会话自己启动的进程。匹配到别人的进程时什么都不停，并当场告诉 Agent 匹配到了谁、该怎么做。12-23 那条命令原样再执行一次，结果是一个进程都不停。

### 功能与交互

对象是 Vibench 启动的所有会话（Router、Worker、Issue 会话；Claude、Codex、Antigravity），所有项目。用户看不到界面变化，变化在 Agent 执行命令的那一刻。

1. **全部是自己的：照常执行**。命令匹配到的进程都是本会话启动的（Agent 进程的后代），行为和原来完全一样，没有任何额外输出。没有匹配到任何进程时也照常（原样返回「没有匹配」）。
2. **有任何一个不是自己的：一个都不停**。命令以失败退出，并打印（标准错误被丢掉时改打印到标准输出）：
   - 一共匹配了几个，其中几个不是本会话启动的，列出前几个的进程号和命令行开头；
   - 匹配到的本会话自己的进程号（如果有）；
   - 该怎么做：自己的进程按进程号结束；别人的进程先用 `ps` 核对进程号、启动时间和命令行，确实要停再按进程号结束；
   - macOS 上模式后面还有以 `-` 开头的参数时，说明它们被当成了模式。

   文字是英文（和 Vibench 发给 Agent 的其他文字一致），大致是：

   ```
   pkill: nothing was signalled. 86 of the 89 matching processes were not started by this session, for example:
     2930  Browser Helper --type=utility …
     66994 claude --output-format stream-json …
   Started by this session: 81234 81240
   End your own processes by PID: kill 81234 81240
   Before ending any other process, check its PID, start time and command line with ps, then use kill <pid>.
   ```
3. **认不出本会话是谁时：一个都不停**。比如命令是由一个已经脱离会话的后台脚本发出的。提示里说明原因，做法同上。
4. **按进程号的 `kill` 不变**。这是要 Agent 走的正路，不拦、不改。
5. **不在 Vibench 会话里时不生效**。用户自己终端里的 `pkill`、`killall` 完全不受影响。

### 不做的事

- **不拦 `kill <进程号>`**，包括 `kill $(pgrep …)`、`lsof … | xargs kill` 这类先查后杀的写法。12 天里约 19 次，占 1 成。按范围拦它需要内核沙箱（见「方案」里被否决的一项）。
- **不拦绕过**：写绝对路径 `/usr/bin/pkill`、用脚本语言自己发信号、`osascript` 退出应用、`launchctl`。这道防护防的是写错，不防故意（和「Worker 之间的限制是引导，不是隔离」一致）。
- **不管远程机器**：`ssh 主机 'pkill …'` 在对方机器上执行，本机的防护够不着。装了 Vibench 设备程序的子设备上，它自己启动的会话有同样的防护；直接 ssh 过去的没有。
- **不改会话的权限模型**，不加确认弹窗，不改 Agent 的提示词。
- **不做「被外部信号结束的会话自动恢复、写明原因」**。这次 24 条会话以 143 退出后，Router 自动换了新会话，Worker 要等消息才回来，有三个 Coordinator 记的是「原因不明」。这是另一件事，要做另开 Issue。
- **不追溯处理这次事故的善后**，那些在「反馈」的 F7。

### 验收标准

1. 在一条 Vibench 启动的真实 Claude 会话里执行 12-23 的命令原文，没有任何进程被结束，输出里有上面第 2 点的提示。
2. 会话里启动一个后台进程，再用 `pkill -f <只匹配它的片段>` 结束它：成功，没有额外输出。
3. 会话外另起一个进程，会话里用能同时匹配它和自己进程的模式执行 `pkill`：两个都还在，提示里列出了会话外的那个，并给出自己那个的进程号。
4. `killall` 同第 2、3 条。
5. Codex 会话同第 1 到 3 条（做法见「风险与待定」，可能分两步上线）。
6. 用户自己终端里的 `pkill`、`killall` 行为不变。
7. 会话里 `kill <自己启动的进程号>` 行为不变。

## Tech Design

### 方案

**Dispatcher 在自己的 `state_dir` 里写两个守卫脚本 `pkill`、`killall`，启动 Agent 进程时把这个目录放到 `PATH` 最前面。** 脚本先用系统的 `pgrep`（或 `killall -s`）算出这条命令会匹配哪些进程，再看它们是不是都在本会话 Agent 进程的后代里：都是，就原样执行系统的命令；有一个不是，就不执行，打印提示，退出码非 0。

关键决定和理由：

1. **在执行时按真实参数判断，不在命令文字上判断**。这样没有「文字里出现 pkill 就误拦」的问题（今天的调查命令里就有几十处 `pkill` 字样），Agent 写的脚本里调用 `pkill` 也管得到，对 Claude、Codex、Antigravity 是同一份实现。
2. **这是 Claude Code 自己用的做法**：它的 Bash 工具把一个 `rm` 的守卫脚本放在 `PATH` 第一位（本机 `…/claude/rm-guard/<hash>/rm`，文件头写着 "Stand-in for rm, first on PATH for Claude's shell commands"）。Dispatcher 往 `state_dir` 写可执行的小脚本也有先例：`apps/dispatcher/src/agents/priority.ts` 的 `yieldingShell` 写 `<state_dir>/shells/bin/zsh`。
3. **「本会话自己的」= Agent 进程的后代**。Dispatcher 给每个 Agent 进程的环境加一个变量，值是 Dispatcher 自己的进程号。守卫脚本从自己往上找祖先，父进程是这个号的那一个就是本会话的 Agent 进程（claude、codex app-server 或 agy）；取一次全机的 `pid ppid` 表，Agent 进程的后代就是「自己的」。Agent 进程本身不算（会话不应该用 `pkill` 停掉自己）。往上找不到（已脱离会话）按「一个都不是自己的」处理。
4. **有一个不是自己的就全部不停（要么全停，要么不停）**，不做「只停自己的、跳过别人的」（用户在 Q366 定的）。理由：语义一句话说得清；`-n`（最新的一个）、`-o` 这类选项不用重新定义；12-23 那条命令下连它自己的进程也不会被误停；匹配到别人本身就说明模式写宽了，应该让 Agent 停下来看。代价是「别的会话恰好也有一个 vite」时，Agent 要多一步按进程号结束。备选「只停自己的并报告跳过了谁」更顺手，但 `-n`、`-o` 的语义会变，也更容易让 Agent 不看提示。
5. **脱离会话的自己的进程认不出来**（`&`、`nohup`、`setsid` 放到后台、被 1 号进程收养的，即 KI-129 那一类）：会被当成「不是自己的」。Agent 按提示核对后用进程号结束。不为它加环境变量标记（`/bin/sh` 起的进程读不出环境，KI-129 已实测）。
6. **守卫只在变量存在时生效**：没有那个变量（不是 Vibench 启动的环境）就直接执行系统的命令。

被否决的做法：

- **内核沙箱（`sandbox-exec`，只允许给同一个沙箱里的进程发信号）**。今天在本机实测：语义正好是要的（沙箱里杀不了外面的、也杀不了另一个沙箱里的，自己的子孙能杀，`kill`、脚本语言、任何写法都管得到）。但是整条会话都在沙箱里之后，Chrome 起不来（它的辅助进程要自己建沙箱，嵌套被系统拒绝，实测 `--headless` 直接退出），`ps` 这类带 setuid 的系统命令要逐个加例外，用 `open` 打开的应用会话自己也关不掉。Worker 天天要开浏览器截图、跑 Storybook 测试，这个代价现在不值得。它是唯一能做到「没法」的办法，记在这里，以后要更强的隔离时从这里接着做（实验脚本和输出在 `tmp/2026-12-23-process-kill-guard/sandbox-signal-probe.*`）。
- **只加规则或提示词**。规则已经有了，12 天 165 次；记忆只有 Claude 在这个项目里读得到。
- **在命令文字上拦（Claude 的 PreToolUse 钩子、权限 deny 规则）**。文档确认这两样在全权限模式下也生效，但只能看文字：会误拦 `rg pkill`、提交说明里的 `pkill`，管不到脚本，Codex 要另做一套。过渡用也没有采用（Q365）。
- **一律禁止 `pkill`、`killall`**。Agent 会自然改用 `kill $(pgrep -f …)`，范围一样宽，等于没防。让顺手的写法变安全，比禁掉它有效。

### 数据变动

- 新增文件：`<state_dir>/guards/bin/pkill`、`<state_dir>/guards/bin/killall`（POSIX sh 脚本，权限 0700），Dispatcher 启动 Agent 进程前写入；内容不对或缺失时重写。不进数据库，不进备份。
- 没有表结构、配置项、协议和接口版本的变化。

### 接口变动

- Agent 进程的环境多两处：`PATH` 最前面多一个目录 `<state_dir>/guards/bin`；多一个变量 `VIBENCH_AGENT_PARENT`，值是启动它的 Dispatcher 的进程号。
- `apps/dispatcher/src/agents/` 新增一个模块（暂名 `kill-guard.ts`）：
  - `killGuard(env, log, stateDir)`（`env` 是会话自己的环境，里面可能有自己的 `PATH`）：写好两个脚本，返回要并进 Agent 环境的 `{ PATH, VIBENCH_AGENT_PARENT }`；写不了只记一行警告并返回空对象，不挡 Agent 启动（和 `commandShell` 一样只是默认值）。
- 守卫脚本的退出码：放行时就是系统命令的退出码；拦下时退出码固定为 1，提示写到标准错误；标准错误被丢到 `/dev/null` 时改写到标准输出。

### 风险与待定

1. **上线之前这段时间本机没有防护**。这个改动不进下一个功能版，要等 1.3.0 发完后的下一次本机升级才到 live（D42、Q338）。这期间按现在的频率每天十几次 `pkill`。用户定了不加过渡用的钩子（Q365）：不动用户的 Claude 全局设置，这期间只靠根 `AGENTS.md` 的规则和那条 Claude 记忆，记在 KI-201。（这段空档 2026-12-23 随本机升级结束，KI-201 已在 live 验收后删除。）
2. ⚠️ **Codex 用登录 shell 跑命令，`PATH` 里的守卫目录会被排到 `/usr/bin` 后面**。设备库里 Codex 的命令都是 `/bin/zsh -lc "…"`；本机实测 `zsh -lc` 和 `bash -lc` 下，放在 `PATH` 最前面的目录会被系统的 `path_helper` 挪到 `/usr/bin` 之后，守卫不生效。Codex 源码里有 `allow_login_shell` 配置，设成 false 后改用 `-c`（来自 Context7 上的 Codex 仓库，没在本机验证）。所以 Codex 分开做、先实测再定：
   - 首选：Vibench 启动的 Codex 关掉登录 shell。要先用真实 codex 证明两件事：命令确实走 `-c` 且守卫生效；mise 管的 node、pnpm、bun、uv 这些常用工具照样找得到。
   - 第二件不成立时的退路：用 Codex 自己的 execpolicy 或 PreToolUse 钩子直接拒绝 `pkill`、`killall` 并给同一段提示（一律拒绝，比 Claude 那边严）。要先验证它在 Vibench 用的 `approvalPolicy: never`、`danger-full-access` 下也生效。
   - Codex 占按名字结束进程的 14%（23/165）。Claude 那一步不等它。
3. ⚠️ **Claude 的 Bash 工具用 shell 快照里的 `PATH`**（快照里有一行 `export PATH=…`）。本机现状是快照的顺序和 claude 进程环境里的一致，但没有证据说明 Dispatcher 新加在最前面的目录一定保得住（用户的 shell 配置有可能把它挪后）。实施的第一步就是用真实 claude 验这一条；保不住时的退路是用 Agent SDK 的 PreToolUse 钩子给每条 Bash 命令前面补一句 `PATH=…`，这要先问用户。
4. **Antigravity 没有验证**。它的命令记录里 12 天没有出现过 `pkill`，放在 Codex 那一步一起实测，不成就先不管并写进 known-issues。
5. **`pkill` 的选项在 macOS 和 Linux 上不一样**（Linux 有长选项、`-e`、`--signal`）。守卫脚本要在两个系统上算出和系统 `pkill` 相同的匹配集合；算不出（遇到不认识的选项）时按「拦下」处理并说明原因，不能放行。
6. **判断和执行之间有一个极短的间隔**：先算匹配、再执行系统命令，中间新出现的进程可能被带上。不处理。
7. **改根 `AGENTS.md`「结束进程只对登记过的进程组」那一条的措辞**（现在只点了 claude、codex）：改成一句「会话里结束进程只按自己启动并核对过的进程号」，其余交给守卫脚本当场说。根文件的改动单独提交。
8. **上线要重启 live 的 Dispatcher，会结束所有会话**。跟下一次本机升级一起，照常先问用户；这个 plan 的任何一步都不重启本机 Vibench。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- **Agent 的环境**：`apps/dispatcher/src/agents/environment.ts` 的 `agentEnvironment()` 是 Dispatcher 自己的环境去掉 `VIBENCH_*` 再并上会话的环境。Claude 在 `agents/claude/sdk-driver.ts`（构造函数里 `agentEnvironment(options.env)` 之后并上 `commandShell(…)`、`mcpWait(…)` 等默认值），Codex 在 `agents/codex/transport.ts` 和 `driver.ts`，Antigravity 在 `agents/agy/process.ts`、`driver.ts`。
- **已有的同类机制**：`agents/priority.ts` 的 `yieldingShell(shell, dir)` 往 `<state_dir>/shells/bin/` 写一个 sh 脚本并把 `SHELL` 指过去；写法（`wx` 新文件再 rename、检查路径确实在目录里）可以照用。
- **Claude 的启动参数**：`settingSources: ['user', 'project', 'local']`、`permissionMode: 'bypassPermissions'`、`extraArgs: { 'replay-user-messages': null }`（就是 12-23 让所有会话中招的那个 `-u`）。
- **进程登记**（`src/orphans.ts`，`kb/docs/dispatcher-internals.md`「进程登记与监控（v18）」）记的是 Dispatcher 自己发信号时认哪些进程组，和这次要加的东西方向相反（这次管的是会话往外发信号），两者不共用代码。
- **Claude Code 自带的 `pkill` 包装**：shell 快照里定义了函数 `pkill`，条件是 `/proc/$CLAUDE_PID/comm` 可读，macOS 上不成立，直接落到 `command pkill`。它用 `command pkill`，所以会走到 `PATH` 上我们的守卫脚本。

### 逻辑变动

- `apps/dispatcher/src/agents/kill-guard.ts`（新）：脚本内容（常量）和 `killGuard()`。脚本逻辑：
  1. 没有 `VIBENCH_AGENT_PARENT`：`exec` 系统的同名命令（按 `PATH` 找自己后面的下一个，不写死 `/usr/bin`）。
  2. 取一次 `ps -axo pid=,ppid=`，从自己的进程号往上找到父进程等于 `VIBENCH_AGENT_PARENT` 的那一个作为根；算出根的全部后代。
  3. 算匹配集合：`pkill` 用系统的 `pgrep` 加同样的筛选参数（去掉开头的信号参数和只属于 `pkill` 的选项）；`killall` 在 macOS 用 `killall -s`（只显示不执行），Linux 上没有试跑选项，直接拦下并提示改用 `pkill`。
  4. 集合为空或全部在后代里：`exec` 系统命令，参数原样。否则打印提示（命令行每个只取前 80 个字符，最多列 5 个），退出 1。
- `agents/claude/sdk-driver.ts`、`agents/codex/transport.ts`（和 `driver.ts`）、`agents/agy/process.ts`（和 `driver.ts`）：把 `killGuard()` 的返回并进环境。探测进程（`inspect.ts`）不需要。
- 文档：`kb/docs/dispatcher-internals.md` 加一节「会话里按名字结束进程的守卫」；`apps/dispatcher/AGENTS.md` 加一行指过去；`kb/docs/claude-code-behavior.md` 记下「Bash 工具的 `PATH` 来自 shell 快照」的实测结论；根 `AGENTS.md` 改那一句（单独提交）；`kb/known-issues.md` 的 KI-201 随上线情况改写或删除。

### 实施步骤

拆成下面两个 Task，每个 Task 自己带验证；上线不单独建 Task。除根 `AGENTS.md` 那一句外，全部在 `apps/dispatcher/` 和 `kb/docs/` 里，同一时间只有一个 Task 改 `apps/dispatcher/src/agents/` 下的环境代码。

- [x] **一、Claude 会话的守卫**（T282，2026-12-23 完成，结果见「实施记录」；core-develop；拥有 `apps/dispatcher/src/agents/kill-guard.ts`、`agents/claude/sdk-driver.ts` 里环境那一段、对应测试和上面列的文档）
  - [x] 先做「风险与待定」第 3 条的实测：`pnpm stack` 里起一条真实 claude，看 Dispatcher 加在最前面的目录在 Bash 工具里是否还在 `/usr/bin` 之前。不成立就停下报告。
  - [x] 先写测试，再写脚本和 `killGuard()`。
  - [x] 接进 Claude 的环境；`session-env.test.ts` 覆盖新变量（可靠性清单 R8）。
  - [x] 真实 claude 走查（见下）。
  - [x] 改文档；根 `AGENTS.md` 那一句单独提交。
- [x] **二、Codex 和 Antigravity 会话**（T283，2026-12-23 完成，结果见「实施记录」；core-develop，依赖 T282；拥有 `agents/codex/`、`agents/agy/` 里环境和启动配置那几处）
  - [x] 按「风险与待定」第 2、4 条先实测，把结果写回这份 plan（见「实施记录」）。
  - [x] Antigravity 接上并走查。
  - [x] Codex 按用户选定的接法（Q370）接上并走查。
- [x] **三、上线**：跟 1.3.0 之后的下一次本机升级，不单独发。升级后在 live 的一条真实会话里重做验收标准第 1 到 3 条。（T284，2026-12-23，三家各一条会话）

### 测试与验证

测试只结束自己起的替身进程：每个用例自己起 `sleep`，命令行里带只属于这个用例临时目录的标记，匹配模式也只用这个标记，这样就算守卫完全失效也碰不到别的进程。不对 dev、live 的 `state_dir` 操作。

- **守卫脚本**（`apps/dispatcher/test/kill-guard.test.ts`，`bun test`）：
  - 用一个替身进程当「Dispatcher」，它的子进程当「Agent」，Agent 的子孙当「自己的」，另起的当「别人的」。
  - 例子：全是自己的放行并真的结束；混有别人的一个都不停、退出 1、提示里有别人的进程号和自己的进程号；没有匹配时原样返回 1；没有 `VIBENCH_AGENT_PARENT` 时原样执行；找不到根时全部拦下；Agent 进程本身被匹配时拦下。
  - 12-23 的命令原文（把模式换成用例的标记，保留写在后面的 `-n -u <uid>`）：一个都不停。这条要先见过它在没有守卫时失败。
  - 对照测试：一组参数组合下，守卫算出的匹配集合等于系统 `pgrep` 同参数的结果（固定的参数表，不随机）。
  - 遇到不认识的选项：拦下，不放行。
- **写入**（同一文件或 `priority.test.ts` 旁边）：内容不对时重写、路径不在 `state_dir` 里时不写、写不了时返回空对象并记警告。
- **环境**：`apps/dispatcher/test/session-env.test.ts` 加新变量和 `PATH` 的断言。
- **真实 claude**（`pnpm stack`，Sonnet）：`kb/docs/verification-steps.md` 第 4 步建 Issue 并启动，在第 5 步「回合进行中」让它依次执行验收标准第 1、2、3、7 条对应的命令（会话外的那个进程由验证的人自己起、自己收）；再走第 8 步打断和第 9 步「工作中重启 Dispatcher」，确认守卫目录和变量在恢复后的进程里还在。Codex 那一步用真实 codex 重复第 1 到 3 条。
- **收尾**：`pnpm test:remote unit --changed`、`pnpm typecheck`；按 `kb/docs/reliability-checklist.md` 对 R8、R12。
- **没法自动验证的**：验收标准第 6 条（用户终端不受影响）由验证的人在普通终端里跑一次 `whence -a pkill` 确认没有守卫目录。

### 实施记录

**第一步（T282，2026-12-23）**：验收标准第 1、2、3、4、6、7 条通过，打断和工作中重启 Dispatcher 之后守卫还在。

- 「风险与待定」第 3 条成立：claude 2.1.354 的快照最后写回进程自己的 `PATH`，用户的 rc 文件把 `/usr/bin` 放到最前也不影响（`kb/docs/claude-code-behavior.md` N20）。
- 对已确认决定的两处调整，都因为和验收标准第 1 条冲突（那条命令带 `2>/dev/null`，提示写到标准错误就看不到）或让提示更有用：标准错误被丢掉时提示写到标准输出；macOS 上点出被当成模式的选项。
- 两个名字是同一个脚本文件，不是两份常量；`yieldingShell` 写文件的部分抽成 `own-program.ts` 共用。
- Linux 的 `pkill -f` 带 `-n`、`-o` 时，守卫脚本自己就是最新的匹配，改成看全部匹配，比系统严。在 Ubuntu 24.04（procps 4.0.4）上对过 25 组参数，匹配集合和系统的一致。
- 给第二步：命令里再开登录 shell 时守卫目录会排到 `/usr/bin` 后面，和「风险与待定」第 2 条说的一样，Codex 要先解决这一点。`killGuard()` 和脚本不认 Agent 是哪一家，可以直接用。

**第二步（T283，2026-12-23）**：

- **Antigravity 成立，已接上**（agy 1.6.2）：命令用 `zsh -c` 跑，守卫目录排在 `/usr/bin` 前面。真实会话里验收标准第 1、2、3、4、7 条通过，重启 Dispatcher 后恢复的会话也一样。
- **Codex 不需要「一律拒绝」的退路**（codex-cli 0.179.0）。它的命令写成 `zsh -lc`，实际多半不是登录 shell：Codex 启动时做一份 shell 快照（读完用户的 rc 文件后的变量、函数和 `PATH`），之后每条命令先读快照，再用 `zsh -c` 跑。`path_helper` 的重排已经在快照里，所以守卫目录排在 `/usr/bin` 后面。实测过的接法：

  | 接法 | 守卫 | 只在 rc 文件里设的变量 | Codex 自己的 `apply_patch` 命令 |
  |---|---|---|---|
  | 现在 | 不生效 | 在 | 在 |
  | 关掉登录 shell（`allow_login_shell = false`，方案的首选） | 总是生效 | 少 59 个，包括 `XDG_CONFIG_HOME` | 在 |
  | 用 `shell_environment_policy.set.PATH` 指定 Dispatcher 自己拼的 `PATH` | 有快照时生效 | 在 | 没了（`command not found`） |
  | 同上，但指定的是先用 `command/exec` 问出来的、app-server 自己的 `PATH` | 有快照时生效 | 在 | 在 |

  后三种在本机都只少 `caddy` 和 `corepack`（原来能找到 2532 个命令），它们只在 rc 文件加的 mise 目录里；node、pnpm、bun、uv 等位置不变。没有快照时（用户关掉 `shell_snapshot`，或 10 秒内没做成），Codex 退回真的登录 shell，指定 `PATH` 的两种不生效，也没有提示；本机 Codex 日志约一天里做成 62 次、失败 0 次。
- **选定最后一种**（用户，Q370，E:6354），和「风险与待定」第 2 条写的首选不同：首选会丢变量，写方案时没料到。接受的代价是没有快照的那条会话没有守卫。做法和升级 Codex 后怎么复验在 `kb/docs/dispatcher-internals.md`「会话里按名字结束进程的守卫」。
- 按选定的做法，真实 Codex 会话里验收标准第 1、2、3、4、7 条通过（第 5 条即此），重启 Dispatcher 后恢复的会话也一样。12-23 的命令原文在 Codex 和 agy 的会话里分别匹配到 114 和 115 个别人的进程，一个都没停。
- 没验证：Linux 上真实的 Codex 和 agy；Vibench 会话里快照真的没做成的情形（只用关掉 `shell_snapshot` 模拟过）；agy 用用户自己的 `~/.gemini`；Codex 当 Router 的会话。

**第三步（T284，2026-12-23，live 853b3d038）**：Claude（2.1.354）、Codex（0.179.0）、Antigravity（agy 1.6.3）各在一条新开的真实会话里，验收标准第 1 到 3 条全部通过；Claude 那条另做了第 4 条（`killall`），通过。

- 装着的两个脚本与该提交的 `kill-guard.sh` 逐字节一致；`pkill`、`killall` 都先解析到守卫。
- 12-23 的命令原文分别匹配到 104、100、102 个进程，其中不是本会话启动的 103、99、101 个，一个都没停。
- 提示里「Started by this session」在这条命令下列出的是会话自己的一个 MCP 进程（命令行里的 `-ui-` 含 `-u`），不是刚起的什么临时进程。照提示结束它会少一个 MCP 服务。
- 没验证：Linux；Codex 快照没做成的会话（Q370 接受的缺口）；Router 会话；重启 Dispatcher 后恢复的会话（live 上不重启）。

### 复盘用到的证据

- 会话原文：`pnpm session:inspect <那条会话的 ID> events --seq 881 --full --db ~/.vibench/data/vibench.sqlite`（命令）、`--seq 894`（它发现写错）、`--seq 900`、`--seq 908`（它读的系统日志）、`--seq 167`、`--seq 183`（00:42 在测试机上的那次）。
- 系统日志：`/usr/bin/log show --start '2026-12-23 01:30:55' --end '2026-12-23 01:31:10' --info --predicate 'eventMessage CONTAINS "pkill"'`，今天还查得到 `sent by pkill[18227]` 一条；系统日志不记每个被结束的进程，其余靠 Worker 当时取的 runningboardd 记录。
- 重现（只列出、不发信号）：`pgrep -f 'bun src/main.ts' -n -u 501`。
- 历史用量：live 设备库 `as_items` 里 `tool_call` 的 `Bash`、`commandExecution` 两类，按 `detail` 里的命令文字统计。
- 过程文件在 `tmp/2026-12-23-process-kill-guard/`（不进版本库）。
