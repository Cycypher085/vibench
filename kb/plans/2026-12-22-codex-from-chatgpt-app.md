---
created: 2026-12-22
tags:
  - dispatcher
  - codex
  - agents
  - models
---

# 找得到 ChatGPT 应用自带的 codex，模型页面写明它不能在这里更新

> 状态：已实施（2026-12-23，T74），还没发布。第二稿由用户批准（2026-12-22），`vibench config set` 能设 codex 的路径是用户在 Q101 里定的。来源是公开仓库的 [issue #3](https://github.com/reorx/vibench/issues/3)。调研的脚本和原始输出在 `tmp/2026-12-22-codex-chatgpt-detect/`，实施的在 `tmp/2026-12-23-codex-from-chatgpt/`（都不进仓库）。
>
> **实施时改了一条决定**（2026-12-23，Coordinator 同意）：「命令行在应用的包里」只认 `<名字>.app/Contents/Resources/` 下面的。原来写的是 `.app/Contents/` 下面的都算，前提是 claude 没有这样的装法，实测不对：Claude Code 从 2.1.354 起，官方安装就把程序自己包成 `claude.app/Contents/MacOS/claude`，照原来的规则它会失去更新按钮。下文已按新规则改过。

## PRD

### 背景

公开仓库的 issue #3（外部用户 JokerQyou，2026-12-22）：他的 Mac 上没有单独装 Codex 命令行，只有 ChatGPT 应用，应用里自带一份，在 `/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex`。Vibench 只在 PATH 里找 `codex`，所以把 Codex 显示成没安装。他现在的办法是把这个文件软链接到 PATH 里的某个目录。

在开发机上实测（2026-12-22，ChatGPT 26.1215.61830，自带的 codex-cli 0.179.0，用临时 HOME、不许写别处的沙箱跑）：

| 看什么 | 结果 |
|---|---|
| 这份命令行能不能给 Vibench 用 | 能。`--version` 正常，`app-server` 的 `initialize` 和 `model/list` 照常应答。默认仍用 `~/.codex`，登录和配置和单独安装的那份共用 |
| 它是什么 | `bin/codex` 是一段 shell 脚本，转去运行同一个包里的 `CodexCLI.app/Contents/MacOS/codex`。旁边的 `codex-package.json` 写着版本 |
| 运行 `codex update` | 立刻以 1 退出：`Error: Could not detect the Codex installation method. Please update manually: https://developers.openai.com/codex/cli/`。直接运行和经软链接运行都一样，什么都没写 |
| `codex doctor` 怎么说 | 安装方式是 `other`，更新方式是 `manual or unknown` |
| 它怎么更新 | 跟着 ChatGPT 应用自己的更新走，命令行这边没有办法 |

所以有两个问题：

1. **找不到**：只装了 ChatGPT 应用的用户，Codex 显示成没安装，用不了。
2. **用软链接绕过去的用户，模型页面给了一个一定失败的更新**：页面照常查到最新版本，写「有新版本 X」并给出「更新到 X」，点了以后 `codex update` 报上面那句错。

### 目标

只装了 ChatGPT 应用的 Mac 上，不用做任何配置，Vibench 就认得 Codex、能用它开会话。模型页面如实写明这份命令行跟着 ChatGPT 应用更新，不给更新按钮。codex 装在别处的，用一条命令指给 Vibench，不用手改配置文件。

### 功能与交互

1. **找 codex 的顺序**：配置里的 `codex_path` → PATH 里的 `codex` → ChatGPT 应用自带的那份。前两步和现在一样，第三步是新加的：只在前两步都没有时才看。
   - 应用自带的那份依次看 `/Applications` 和 `~/Applications` 下的 `ChatGPT.app`、`Codex.app`（应用改名前的名字），路径都是 `Contents/Resources/codex-cli/bin/codex`，文件存在才算。
   - 两份都有时用 PATH 里的：那是用户自己装的，能更新，各版本分目录存放，更新不影响正在跑的会话。
   - 每次用到时现找，不重启 Dispatcher。之后用户另装了一份到 PATH，下一次就用它。
2. **模型页面的版本一格**：Codex 用的是应用里的那份时，写「0.179.0 · 随 ChatGPT 应用更新，不能在这里更新」，没有按钮，也不去查最新版本。
   - 用软链接、或把 `codex_path` 指到应用里的，同样这样显示：看的是文件实际在哪，不是怎么找到的。
   - ChatGPT 应用更新以后，点这个 Agent 的「刷新模型目录」，版本和模型目录就换成新的。页面开头那句「设备上的命令行更新以后，点刷新」已经说了这一点，不另加说明。
3. **更新被调用时直接拒绝**：没刷新的旧页面或别的调用方仍然发起更新时，设备不运行 `codex update`，回一句原因。页面上显示「更新没有成功 · 这份 Codex 是 ChatGPT 应用自带的，要更新就更新 ChatGPT 应用。」
4. **没安装的文字不变**：三处都没有时，仍然是「没有找到 Codex 的命令行 `codex`…」。
5. **用命令设 codex 的路径**（安装版，在装着 Vibench 的那台 Mac 的终端里）：
   - `vibench config set dispatcher.codex_path <路径>`：写进 `dispatcher.toml` 的 `codex_path`。路径必须是绝对路径或以 `~/` 开头，不是就报「dispatcher.codex_path 必须是绝对路径或以 ~/ 开头」，什么都不写。不检查文件在不在：设错了，模型页面上 Codex 显示没安装。
   - 设完提示「已设置 dispatcher.codex_path。vibench service restart dispatcher（会结束进行中的会话，之后自动恢复）之后生效。」和别的 Dispatcher 配置一样，不替用户重启。
   - `vibench config get dispatcher.codex_path` 打印设的值，没设是空行。`vibench config unset dispatcher.codex_path` 去掉它，回到第 1 条的自动查找。
   - `vibench config list` 多一行。没设时写「dispatcher.codex_path = （在 PATH 中查找，找不到再看 ChatGPT 应用自带的）  （dispatcher.toml）」。
   - 做法和现有的 `dispatcher.agy_path` 完全一样。只装了 Dispatcher 的子设备上没有这个命令，仍然改它自己的 `dispatcher.toml`。

### 不做的事

- 不查 ChatGPT 应用有没有新版本，不替用户更新 ChatGPT 应用。
- 不在别的位置找 ChatGPT 应用（比如用 Spotlight 按应用标识搜）。装在别处的用第 5 条的命令指过去。
- 不给 claude 加同样的命令（`claude_path` 仍然只能手改 `dispatcher.toml`），没有人提过。
- 不在模型页面上设路径，也不在「没安装」的文字里提这条命令。
- 不改 Homebrew、npm 装的命令行在页面上的显示，它们仍然有「运行更新」。
- 不在 GitHub 的 issue 下回复或关闭，发布后由用户决定。

### 验收标准

- PATH 里没有 `codex`、也没有设 `codex_path`、装了 ChatGPT 应用的 Mac 上：模型页面的 Codex 显示已安装，有版本和模型目录；用 Codex 开一条会话能跑完一个回合。
- 这时版本一格写「随 ChatGPT 应用更新，不能在这里更新」，没有更新按钮。
- PATH 里有 `codex` 时，用的是 PATH 里的那份，版本一格和现在一样（查最新版本、能更新）。
- 把 PATH 里的 `codex` 软链接到应用里那份时，版本一格同样写「随 ChatGPT 应用更新，不能在这里更新」，没有更新按钮。
- 三处都没有时，Codex 显示没安装，文字和现在一样。
- 安装版上运行 `vibench config set dispatcher.codex_path <应用里那份的路径>`，重启 Dispatcher 后，模型页面的 Codex 用的是这个路径；`get`、`list` 看得到它；`unset` 并重启后回到自动查找。给一个相对路径会被拒绝，`dispatcher.toml` 不变。

## Tech Design

### 方案

**找的那一处加一步，「能不能更新」由设备按文件实际所在的位置判断，用一个新的错误码告诉页面。** 找 codex 只有一处代码（Dispatcher 启动时交给 Codex 驱动的那个函数），会话、检查、版本、更新都经过它，所以只改这一处。命令行在不在某个应用的包里，由共用的版本检查按解析掉链接后的真实路径判断，和现在判断 Homebrew、npm 是同一个位置、同一种做法。

| 决定 | 理由 | 否决的备选 |
|---|---|---|
| PATH 优先，应用自带的垫底 | PATH 里的是用户明确装的，能在页面上更新；独立安装各版本分目录，更新不碰正在跑的进程。应用更新时会换掉整个包，见「风险与待定」 | 应用自带的优先（不能更新，还多一个没验证的风险）；两份都列出来让用户选（为一个少见的情况加界面） |
| 只认 `<名字>.app/Contents/Resources/` 下面的 | 应用把别的程序带在 Resources 里；程序自己的可执行文件在 `Contents/MacOS/`。Claude Code 的官方安装是后一种，它自己能更新 | `.app/Contents/` 下面的都算（误伤 Claude Code）；只对 Codex 判断（以后 Codex 自己的安装也包成应用时会误判） |
| 按真实路径判断，不记「是从哪一步找到的」 | 软链接和 `codex_path` 指到应用里的，`codex update` 同样失败。issue 里的用户现在就是软链接 | 只在第三步找到时才标记（软链接的用户仍然看到一定失败的更新按钮） |
| 新加错误码 `agent_update_unsupported`，随 `agent.version` 的结果和 `agent.update` 的失败带回 | 页面要分清「查不到最新版本，但可以试着更新」（Homebrew、npm）和「不能在这里更新」。现有的 `agent_latest_unsupported` 说的是前一种 | 沿用 `agent_latest_unsupported`、让页面从英文 `message` 里认 ChatGPT（靠解析句子表达含义）；在结果里加一个「由谁管理」的字段（改协议结构，现在只有这一种情况用得上） |
| 不查最新版本 | 应用里的版本由应用决定，公开发布的最新版本和它对不上，写出来只会误导 | 照常向发布地址问，写「有新版本，但要更新 ChatGPT 应用」 |
| 设备在运行更新前自己拒绝 | 不依赖页面是否已经不给按钮；直接拒绝比跑一次必然失败的命令清楚 | 照常运行 `codex update`，把它的报错原样显示 |
| `dispatcher.codex_path` 照 `dispatcher.agy_path` 做：只检查写法，不检查文件，不自动重启 | 已有的做法，用户学一次就会；重启 Dispatcher 会结束进行中的会话，什么时候重启该由用户定 | 设的时候检查文件存在（命令行和 Dispatcher 可能看到不同的环境，路径也可能之后才装好）；设完自动重启 |
| 协议版本和接口版本各加 1 | 设备上找得到 codex 的范围变了，Server 看得到；子设备只在协议版本不一致时自动升级，不升版本它们就一直是旧行为。页面要认新错误码，旧页面会给出失败的按钮 | 不升版本（子设备不跟着变） |

### 数据变动

不改表结构。`dispatcher.toml` 的 `codex_path` 是已有的键，含义不变，这次只是多了一个写它的入口；不设时的查找多了第三步。

### 接口变动

**协议**（`packages/protocol`，`PROTOCOL_VERSION` 现在是 50，加 1；先加示例消息）

- `ERROR_CODES` 加 `agent_update_unsupported`：`agent.version` 里和 `latest: null` 一起出现，或 `agent.update` 失败时出现，表示这份命令行在某个应用的包里，由那个应用更新。`message` 写明应用的名字。
- 没有新命令，结果的结构不变。

**HTTP**（`packages/http`，`API_VERSION` 现在是 179，加 1）

- `AgentVersion.error.code` 多一种取值 `agent_update_unsupported`；`update.state: 'failed'` 的 `error.code` 也可能是它。结构不变，只改注释。

**Dispatcher**（`apps/dispatcher/src/config.ts`）

```ts
// configured → PATH 里的 codex → 应用自带的。appDirs 默认是 /Applications 和 ~/Applications，测试传自己的。
resolveCodexPath(configured: string | undefined, path: string | undefined, appDirs: string[]): string | undefined
```

**命令行**（`apps/cli`）

- `vibench config get|set|unset|list` 认识新的键 `dispatcher.codex_path`，读写 `dispatcher.toml` 的 `codex_path`。用法那一行不变。

以上两个版本号在实施时取当时的下一个：别的在做的工作也可能先加。

### 风险与待定

- ⚠️ **ChatGPT 应用更新时，正在跑的 Codex 会话会怎样，没有验证（以下是推测）。** 应用更新会换掉整个 `ChatGPT.app`。已经在跑的 `codex app-server` 主程序不受影响，但它用到的同一个包里的其他文件（`codex-path/rg`、`bin/codex-code-mode-host`）是用到时才按路径找的，更新的那一刻可能找不到，或者新旧版本对不上。独立安装的没有这个问题。用软链接的用户现在已经是这样。实施时在 `kb/known-issues.md` 记一条「没验证」，有人碰到再处理。
- **`Codex.app` 这个名字下的路径没有验证。** 开发机上只有 `ChatGPT.app`。命令行自己的文字里两个名字都有，应用标识仍是 `com.openai.codex`，所以把它也列进去；路径对不上就只是找不到，没有别的影响。
- **应用里的目录结构是 OpenAI 的内部安排，没有文档。** 以后变了，就回到「没安装」，用户可以设 `codex_path`。
- **从 launchd 起的 Dispatcher 运行应用包里的命令行，没有在安装版上试过。** 开发机上从终端运行正常，issue 里的用户经软链接用着也正常，实施的验证里用编译出的二进制再确认一次。
- **版本检查会每分钟重问一次。** Server 对带 `error` 的版本结果只留 1 分钟（Homebrew、npm 现在也是这样）。应用自带的那份每次只多运行一个 `--version`，不联网，先不管。
- **判断「在应用的包里」对三家都生效。** 规则写在三家共用的地方：命令行的真实路径在某个 `<名字>.app/Contents/Resources/` 下面，就不运行它的 `update`。claude 自己的应用包（`claude.app/Contents/MacOS/claude`，2.1.354 起）不算，照常更新，有测试守着。别的应用自带 claude 或 agy 的情况没有见过，万一有，往签过名的应用包里写东西的更新本来也不该由 Vibench 触发。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- **找 codex**：`apps/dispatcher/src/main.ts` 里交给 `CodexDriver` 的 `() => config.codexPath ?? Bun.which('codex') ?? undefined`，只有这一处。驱动的 `open`、`inspect`（`agents/codex/inspect.ts`）、`version`、`update` 每次都调它现找。claude 的同类函数是 `config.ts` 的 `resolveClaudePath`。
- **版本和更新**：`apps/dispatcher/src/agents/maintenance.ts`，三家共用。`agentVersion` 同时运行 `--version` 和 `latestVersion`；`latestVersion` 先用 `packageManager(realpathSync(path))` 判断 Homebrew、npm，是的话回 `latest: null` 加 `agent_latest_unsupported`，不联网。`updateAgent` 直接运行 `<命令行> update`。
- **Server**：`apps/server/src/domain/agent-versions.ts` 把设备的 `error` 原样放进 `AgentVersion`；更新失败时把设备的错误放进 `update.state`（`agent_update_failed` 等三种只留 `code`、`message`，输出另放）。这次不用改逻辑。
- **页面**：`apps/web/src/lib/agent-versions.ts`。`cellOf` 的最后一支是「查不到最新版本（原因）」加「运行更新」；`latestFault` 从 `agent_latest_unsupported` 的 `message` 里取包管理器的名字；`updateReason` 按错误码写更新失败的原因。没安装的文字在 `lib/agent-models.ts`。
- **命令行的配置**：`apps/cli/src/admin/config-command.ts` 的 `dispatcherKeys` 列着三个读写 `dispatcher.toml` 的键（`dispatcher.claude_proxy`、`dispatcher.agy_proxy`、`dispatcher.agy_path`）。`set` 里只有 `agy_path` 走 `dispatcherProblem` 的路径检查，其余两个按代理地址检查；`list` 的缺省说明按「是不是 `agy_path`」二选一；`readBy` 对这几个键提示重启 Dispatcher。`config.ts` 的 `dispatcherProblem` 对代理以外的键已经是「绝对路径或以 `~/` 开头」；`import-live-env` 早就把 `VIBENCH_CODEX_PATH` 导成 `codex_path`。Dispatcher 读配置时对 `codex_path` 做 `~` 展开。
- **文档里的说法**：`kb/docs/dispatcher-internals.md`「Codex」写着「路径来自 `codex_path`，缺省从 PATH 查找」；`kb/docs/claude-code-behavior.md`「命令行的版本与更新」记着三家 `update` 的实测。

### 逻辑变动

- `packages/protocol`（单独提交）：`fixtures/valid/` 加 `result.agent.version.app.json`（`current` 有值、`latest: null`、`error.code` 是新码）和一条 `agent.update` 以新码失败的结果 → `common.ts` 的 `ERROR_CODES` 和 `PROTOCOL_VERSION` → `pnpm gen:schema`。
- `apps/dispatcher/src/config.ts`：`resolveCodexPath`。应用自带的路径是常量：两个目录、两个应用名、`Contents/Resources/codex-cli/bin/codex`，用 `statSync(…, { throwIfNoEntry: false })?.isFile()` 判断。这两个目录不是受保护的位置，不用先起子进程探测。
- `apps/dispatcher/src/main.ts`：换成 `resolveCodexPath(config.codexPath, process.env.PATH, [...])`。
- `apps/dispatcher/src/agents/maintenance.ts`：
  - 在 `packageManager` 旁边加一个只看字符串的函数：真实路径里有 `/<名字>.app/Contents/Resources/` 就返回应用名，否则 undefined。
  - `latestVersion`：先判断它，是的话回 `latest: null` 和 `agent_update_unsupported`，`message` 形如 `codex comes with ChatGPT.app, which updates it`，不联网。
  - `updateAgent`：确认装了以后先判断它，是的话抛 `CommandError('agent_update_unsupported', …)`，不起进程。
- `apps/dispatcher/src/agents/codex/driver.ts`、`inspect.ts`：`codex was not found; set codex_path` 这句不变。
- `apps/dispatcher/dispatcher.example.toml`：`codex_path` 的注释写明缺省的查找顺序。
- `apps/cli/src/admin/config-command.ts`：`dispatcherKeys` 加 `['dispatcher.codex_path', 'codex_path']`；`set` 里走路径检查的条件从「是 `agy_path`」改成「是路径的键」（两个）；`list` 的缺省说明给 `codex_path` 写第 5 条那一句，`agy_path` 的不变。`get`、`unset`、`readBy` 按 `dispatcherKeys` 走，不用改。
- `packages/http/src/agent-directory.ts`（单独提交）：注释里加新错误码。`apps/server/src/http/api-contract.ts`、`API_VERSION`、`pnpm api:contract --record --base HEAD`。
- `apps/web/src/lib/agent-versions.ts`：
  - `cellOf`：`release.error?.code === 'agent_update_unsupported'` 时回「随 {应用名} 应用更新，不能在这里更新」，`update: null`。放在「有新版本」「已是最新」之前。应用名从 `message` 里取（和 `latestFault` 取包管理器名字同一种做法），取不到写「随所在的应用更新，不能在这里更新」。
  - `updateReason`：加 `agent_update_unsupported` 一支：「这份 {Agent 名} 是 {应用名} 应用自带的，要更新就更新 {应用名} 应用。」
  - `updateOutcome` 里「已经是最新」的判断把新码和 `agent_latest_unsupported` 一样排除。
  - 更新以新码失败时，标题后面不写「可以再试」：再试一定还是失败，页面上也没有按钮。
- `apps/web/src/storybook/`：假 Server 的版本数据和 `scenes/models.ts` 加一种「应用自带」的情况。
- 文档，和代码同一个提交：
  - `kb/docs/dispatcher-protocol.md`：新版本一节，写新错误码和查找范围的变化。
  - `kb/docs/dispatcher-internals.md`：「Codex」的「路径与版本」改成三步；「Agent 的版本与更新（v47）」加「在应用包里的不运行 `update`」。
  - `kb/docs/claude-code-behavior.md`「命令行的版本与更新」：记下 ChatGPT 应用自带的那份的实测（背景里那张表）。
  - `kb/docs/server-api.md`：`AgentVersion.error` 的说明加新码。
  - `kb/docs/deployment.md`「安装版」讲 `config` 的那几条里加一条 codex 的路径；`kb/docs/cli-internals.md` 讲 `dispatcher.claude_proxy` 是伪键的那一条补上另外三个。
  - `kb/known-issues.md`：加「风险与待定」第一条。
  - 模型页面的 plan（`kb/plans/2026-12-22-model-refresh/index.md`）「界面」里版本一格的写法加这一种。

### 实施步骤

- [x] 协议：示例消息 → `ERROR_CODES`、`PROTOCOL_VERSION` → schema（单独提交）。
- [x] Dispatcher：先写 `resolveCodexPath` 和「在应用包里」两处的测试，看它们失败，再实现；接到 `main.ts`。
- [x] `packages/http` 的注释（单独提交）；Server 的契约、`API_VERSION`、指纹。
- [x] Web：版本一格、更新失败的原因、假 Server 和场景，先写测试。
- [x] 命令行：`dispatcher.codex_path`，先写测试。
- [x] 文档和 `kb/known-issues.md`。
- [x] 编译 Dispatcher，按「测试与验证」做真实检查（2026-12-23）。会话那一条没有设 `VIBENCH_CODEX_PATH`，直接用第三步自动找到的那份；另起一套 PATH 里的 `codex` 是指向应用的链接，同样不能更新。

### 测试与验证

| 对象 | 测试 |
|---|---|
| `resolveCodexPath` | 临时目录当 `appDirs`：设了 `codex_path` 用它；PATH 里有就用 PATH 的，哪怕应用里也有；PATH 里没有时找到应用里的；第一个目录没有、第二个有；`ChatGPT.app` 没有、`Codex.app` 有；都没有是 undefined；路径是目录不是文件时不算 |
| 判断「在应用包里」的函数（任意路径都要成立的规则） | 例子加固定种子的 property test：路径里有 `/X.app/Contents/Resources/` 才返回 `X`；Homebrew、npm、独立安装和 Claude Code 自己的 `claude.app/Contents/MacOS/claude` 返回 undefined |
| `agentVersion`、`updateAgent` | 替身命令行放在临时目录的 `Fake.app/Contents/Resources/codex-cli/bin/` 下（要真的文件，链接会被解析走；整个测试文件只建一次）：`version` 回 `latest: null` 加新码，假发布地址没有收到请求；`update` 以新码失败，替身没有被以 `update` 运行过；经软链接指过去结果相同；Claude Code 官方安装那种 `claude.app/Contents/MacOS/claude` 照常查最新版本、能更新。等具体事件，不等固定时间 |
| 协议 | 新示例消息的往返 |
| `vibench config` 的 `dispatcher.codex_path`（`apps/cli/test/admin/config-command.test.ts`） | 现有 Antigravity 那条用例的做法照搬：`set` 后 `get`、`list` 看得到，`unset` 后 `dispatcher.toml` 里没有这个键、别的键（`claude_proxy`、`token`）原样；没设时 `list` 写第 5 条那一句；相对路径被拒绝、文件不变；`agy_path` 的缺省说明没有变 |
| 页面的文字（`agent-versions.ts`） | 新码时版本一格的文字、没有 `update`；`message` 里取不到应用名时的写法；更新以新码失败时的原因；Homebrew 的显示不变 |
| 模型页面的故事 | 按 `kb/docs/storybook.md` 判断要不要加进现有故事；加的话只加一种状态 |

收尾命令：`pnpm test:remote unit --changed`、根目录 `pnpm typecheck`；改了故事跑 `pnpm test:remote stories`。按 `kb/docs/reliability-checklist.md` 对一遍，至少 R1（假 Server 跟上新错误码）。

对着真实的命令行（用 `pnpm stack`，不用 dev 组；只读和开会话，不运行任何 `update`）：

- **编译后的二进制找得到**：PATH 里去掉 `codex` 所在的目录、不设 `VIBENCH_CODEX_PATH`，起编译出的 Dispatcher，`agent.inspect` 的 Codex 是已安装、版本是应用里的那个。子进程和路径相关，测试通过不等于二进制可用。
- **能开会话**：`VIBENCH_CODEX_PATH=/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex` 起 `stack up --codex`，按 `kb/docs/verification-steps.md` 用 Codex 走第 4–7 步（创建 Issue、回合进行中、回合结束、追加消息）。
- **页面**：同一个 stack 上打开模型页面，Codex 的版本一格写「随 ChatGPT 应用更新，不能在这里更新」，没有按钮；用接口直接发一次更新（设备会拒绝，不运行 `codex update`），页面显示第 3 条的原因，应用里的文件没有变。
- **PATH 优先**：不设 `VIBENCH_CODEX_PATH`、PATH 照常时，版本一格和现在一样。
- **命令行**：编译出的 `vibench` 指着临时根目录（`VIBENCH_HOME`，不碰 `~/.vibench`）运行 `config set`、`get`、`list`、`unset` 各一次，看 `dispatcher.toml`。live 上真的设一次要重启 live 的 Dispatcher，不做。

没法在开发机上验证的：只装了 ChatGPT 应用、从 launchd 起的安装版（开发机两份都有）。发布后请 issue 里的用户去掉软链接试一次。
