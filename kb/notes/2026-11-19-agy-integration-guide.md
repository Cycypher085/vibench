---
created: 2026-11-19
updated: 2026-12-17
tags:
  - antigravity
  - agy
  - acp
  - gemini
  - agent
  - dispatcher
  - research
status: used
used_in:
  - kb/plans/2026-12-17-multi-agent-router/agy.md
  - kb/plans/2026-12-16-agy-integration/index.md
---

# Antigravity CLI（agy）的 ACP 协议与实测行为

给实现和维护 agy 接入的人：agy 经 ACP 会发什么、收什么、哪里会出错。**怎么接进 Vibench 写在开发规划里**：[kb/plans/2026-12-16-agy-integration/](../plans/2026-12-16-agy-integration/index.md)，这里只留事实。

本文 2026-11-19 从另一个项目的接入经验整理而来（那边用 agy 1.5.10–1.5.12 做无工具的纯聊天）。2026-12-16 用 agy 1.5.31、1.5.32 在真实 git 仓库里带着全部工具重测，改掉了过时的结论，补上了当时没测的部分。

## 依据标记

- **[实测]**：2026-12-16 在本机 agy 1.5.31 / 1.5.32 上测的。
- **[11 月实测]**：那个项目在 1.5.10–1.5.12 上测的，这次没有重测。
- **[官方]**：官方文档、changelog 或 ACP 规范的原文。
- **[推测]**、**[未验证]**：照字面理解。

## 0. 这次改掉的结论

| 11 月的写法 | 现在 |
|---|---|
| 合规是灰色地带，建议默认关闭 | 官方 FAQ 已明确允许，不需要默认关闭（第 1 节） |
| 第三方模型只给白名单编辑器，只开放 Gemini | 每个 ACP 客户端都拿到账号的全部模型 [官方、实测]。Vibench 按用户的决定只列 Gemini，见规划 |
| `tool_call_update` 不带工具输出 | 1.5.19 起带 `rawOutput` 和 `content`，编辑带 diff [官方、实测] |
| 不要用 `--dangerously-skip-permissions` | 可以用。Vibench 的会话都有全部权限，用它就不再有权限请求 [实测] |
| 取模型目录要真的建一次会话 | `agy models` 直接列出，不留会话 [实测] |
| 取消之后紧接着发的 prompt 不受影响（1.5.1 changelog） | **会一起被取消**，要等被取消的那个返回 [实测] |
| 不加载 `~/.agents/skills/` | 1.5.16 起加载 [官方、实测]，所以 herdr 的 skill 会进来，要隐藏 |
| 隐藏 skill 只有用专门的 `--gemini-dir` 才好做 | 用 `--add-dir` 带一个 Vibench 自己的目录就行（第 8 节） [实测] |
| 查额度要读 token，不能做 | `agy usage --json` 给出结构化的额度 [实测] |
| 会话在 Server 的适配器里解释 | 会话在设备上运行，解释在 `packages/sessions`，见规划 |

## 1. 使用条款

官方 FAQ（https://antigravity.google/docs/faq ，2026-12-16 抓取）：

> Running the unmodified Antigravity harness through its supported interfaces is permitted—including wrapping it with a third-party UI (for example, via Agent Client Protocol), calling it as a tool or subagent from another harness, using the Antigravity CLI in headless mode, or configuring it through supported customization and extension mechanisms…

Vibench 启动未经修改的官方 `agy`、经 ACP 驱动，正是这里列出的用法。同一篇 FAQ 仍然禁止的几件事，实现时不能做：

- 在第三方软件里直接使用 Antigravity 的凭据或 OAuth token。所以不读 `acp_token.json`、`~/.gemini/oauth_creds.json`，不调用 ACP 的 `authenticate`。
- 修改或绕过运行时；把 agy 当成裸模型代理，给别的 agent 循环供模型。
- 在用户之间共享、汇集或转售额度。

另外不在 `clientInfo` 里冒充别的客户端，照实写 `vibench`。

## 2. 安装、登录与版本

- **登录在 macOS 钥匙串里**。改 HOME 就会变成未登录；`--gemini-dir` 换掉配置目录不影响登录 [实测]。写钥匙串失败时凭据会存成文件 [官方]，这时换了 `--gemini-dir` 会看不到登录 [推测]。
- **登录方式**：终端里运行 `agy`，或者 `agy login`（1.5.28 起）[官方]。
- **未登录的表现** [实测]：

  | 调用 | 结果 |
  |---|---|
  | `session/new` | 约 0.1 秒返回 `-32000 Authentication required` |
  | `agy models`、`agy usage --json` | 退出码 1，stderr 是 `Error: Please sign in to …` |

  子进程设 `BROWSER=/usr/bin/false`，免得后台弹出浏览器。stdout 可能混进登录提示和带参数的授权 URL，不是 JSON 的行只计数，不记内容 [11 月实测]。
- **版本**：`agy --version`（约 0.1 秒），或 `initialize` 响应的 `agentInfo.version`。
- **自动更新**：agy 几乎每周发版，运行时会原地替换自己的可执行文件。这次测试期间它就从 1.5.31 换成了 1.5.32。给自己启动的进程设 `AGY_CLI_DISABLE_AUTO_UPDATE=true`；用户在终端里用 agy 时照样会更新，所以拿不到固定版本。按实际读取的字段检查，不按版本号放行。

和接入有关的版本变化 [官方 changelog]：

| 版本 | 变化 |
|---|---|
| 1.5.0 | ACP 支持图片、回合中追加输入、模式、`session/resume` |
| 1.5.3 | 客户端关闭连接后，agy 等后端存完再退出 |
| 1.5.4 | 修复恢复后模式和二次批准的问题 |
| 1.5.16 | 加载 `~/.agents/skills` |
| 1.5.19 | ACP 的工具输出修复；`agy conversations list / clean` |
| 1.5.22 | `agy usage` |
| 1.5.23 | `session/fork` |
| 1.5.26 | HTTP MCP 不再需要 `--process-per-session` |
| 1.5.28 | `agy login` / `agy logout` |
| 1.5.31 | ACP 里可用 `/usage`；模型族有默认档位 |
| 1.5.32 | `AGY_CLI_AUTO_COMPACT_OVERRIDE` 在 ACP 下生效；额度错误分类修复 |

## 3. 启动与退出

```sh
cd <项目目录>
agy acp --dangerously-skip-permissions [--add-dir <绝对路径>] [--gemini-dir <绝对路径>]
```

| flag | 作用 |
|---|---|
| `--dangerously-skip-permissions` | 编辑、写文件、执行命令都不再发权限请求；`default` 和 `accept-edits` 两种模式都验证过 [实测] |
| `--add-dir <目录>` | 加一个工作目录，其中 `.agents/` 下的 skill 和 `skills.json` 生效 [实测] |
| `--gemini-dir <绝对路径>` | 整套替换 `~/.gemini`。给相对路径时静默回退到 `~/.gemini` [11 月实测]。测试一律用它，加上临时 cwd |
| `--disable-telemetry` | 不再连 `play.googleapis.com` [11 月实测] |
| `--log-file <绝对路径>` | 日志位置，默认在 `<gemini-dir>/antigravity-cli/log/` [官方] |
| `--agent <名字>` | 选自定义 agent；名字不存在时静默用默认 agent [11 月实测] |

**环境变量**：

- `GEMINI_API_KEY`、`GOOGLE_API_KEY` 会让 agy 悄悄改成按量计费；`AGY_ADC_AUTH`、`GOOGLE_APPLICATION_CREDENTIALS` 会换成 GCP 凭据；`GEMINI_HOME` 会换配置目录 [11 月实测、官方]。启动前要去掉。
- `VIBENCH_*` 变量能传到 agent 执行的命令里 [实测]。

**耗时与资源**：

| 项目 | 数字 |
|---|---|
| `initialize` | 约 0.1 秒 [实测] |
| `session/new` | 多为 2.4–5 秒，**有一次 47 秒** [实测] |
| `session/resume` | 2.5–3.5 秒 [实测] |
| `agy models`、`agy usage --json` | 约 5 秒 [实测] |
| 每个进程的内存 | 约 225 MB [11 月实测] |

**退出** [实测]：关闭 stdin 后 10–20 毫秒退出，退出码 0。命令执行中给进程组发 SIGTERM，约 30 毫秒退出，命令也一起结束。要能恢复，就先关 stdin、等它自己退出。

**stdout** 一行一个 JSON，只按 LF 分行。

## 4. 建会话

### 4.1 initialize

```json
→ {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":1,
    "clientCapabilities":{"fs":{"readTextFile":false,"writeTextFile":false},"terminal":false},
    "clientInfo":{"name":"vibench","version":"…"}}}
```

响应的 `agentCapabilities` 里有 `loadSession`、`promptCapabilities`（image、audio、embeddedContext）、`mcpCapabilities.http`、`sessionCapabilities`（resume、close、load、list、fork、additionalDirectories），以及 `_meta.antigravity`（tier、`systemPrompt.append`、autoReview、turnUsage）[实测]。

帧里要有 `"jsonrpc":"2.0"`，Codex app-server 没有这个字段。

### 4.2 session/new

```json
→ {"jsonrpc":"2.0","id":2,"method":"session/new","params":{
    "cwd":"/abs/project",
    "mcpServers":[{"type":"http","name":"…","url":"http://127.0.0.1:…","headers":[{"name":"Authorization","value":"Bearer …"}]}],
    "_meta":{"antigravity":{"systemPrompt":{"append":"…"}}}}}
← {"jsonrpc":"2.0","id":2,"result":{"sessionId":"<UUID>",
    "models":{"availableModels":[{"modelId":"gemini-4-neon-high","name":"…"},…],"currentModelId":"gemini-4-neon-high"},
    "modes":{"currentModeId":"default","availableModes":[default, accept-edits, auto, plan]},
    "configOptions":[model, thought_level, mode],
    "_meta":{"antigravity":{"tier":{"name":"Google AI Pro",…}}}}}
```

- `mcpServers` 必须带，没有就传 `[]`。
- **返回里偶尔没有 `models`** [实测，一次]：只有一个 mode 选项。这时 `set_model` 返回 `-32602 Unknown model ID`。这是 agy 没取到目录，不是模型不存在，重新建一次就好。
- `systemPrompt.append` 追加在 agy 的基础指令之后，不替换它 [11 月实测]。

### 4.3 选模型与模式

- `session/set_model {sessionId, modelId}`，modelId 是带档位的完整 ID。
- `session/set_config_option` 可以单独设 `thought_level` [实测]。
- `session/set_mode {sessionId, modeId}`。新会话是 `default`。

### 4.4 session/resume

新进程里 `initialize` 之后调 `session/resume {sessionId, cwd, mcpServers}`，不重放历史 [实测]：

- 对话历史还在。命令执行中被 SIGKILL 的会话也能恢复。
- 恢复仍用创建时的工作目录。即使进程和 `session/resume` 都指定新目录，`pwd` 仍返回旧目录。Vibench 的会话目录固定，换目录继续需要新会话。
- **模型回到账号的默认模型，模式回到 `default`**，要重新设一次。
- 当初追加的系统提示词仍然有效，不用重传；重传的新内容也会生效。
- 会话不存在时返回 `-32603`，消息以 `Failed to read session` 开头。其他调用用了未知会话返回 `-32002 Session not found`。

## 5. 回合

### 5.1 开始与结束

`session/prompt` **到回合结束才返回**，`stopReason` 见过 `end_turn` 和 `cancelled`，规范里还有 `max_tokens`、`max_turn_requests`、`refusal`。没有单独的「已收到」回执。

```json
→ {"jsonrpc":"2.0","id":4,"method":"session/prompt","params":{"sessionId":"…","prompt":[{"type":"text","text":"…"}]}}
← {"jsonrpc":"2.0","id":4,"result":{"stopReason":"end_turn","usage":{…}}}
```

### 5.2 回合中追加输入

回合没结束时再发一个 `session/prompt` [实测]：

- **前一个 prompt 约 20 毫秒后就返回 `end_turn`**，此时它启动的工具还在运行。
- 后一个在真正结束时返回，回答覆盖了两条输入。

所以只有**所有发出的 prompt 都返回了**，回合才算结束。

### 5.3 打断

`session/cancel` 是通知，没有 id [实测]：

- 被取消的 prompt 20–30 毫秒内返回 `cancelled`，运行中的工具标成 `failed`，命令进程被结束。
- **在它返回之前发的下一个 prompt 会一起被取消**。等它返回后再发就正常。
- 空闲时取消不影响后面的 prompt，但**会结束正在运行的常驻命令**（5.6）。

### 5.4 `session/update` 的种类

| 种类 | 内容 |
|---|---|
| `agent_message_chunk` | 正文片段，带 `messageId`（如 `step-3`），同一段话的片段 ID 相同 |
| `agent_thought_chunk` | 思考内容 |
| `tool_call`、`tool_call_update` | 见 5.5 |
| `usage_update` | `used` / `size` 是上下文占用；`_meta.antigravity.turnUsage` 是本轮累计用量 |
| `session_info_update` | 自动标题 |
| `available_commands_update` | 可用的斜杠命令和 skill，不消耗额度，适合检查某个 skill 有没有加载 |
| `config_option_update`、`current_mode_update` | 设置变化 |

用量口径 [11 月实测，这次的数字也符合]：`totalTokens = inputTokens + cachedReadTokens + outputTokens`。`inputTokens` 不含缓存命中，`outputTokens` 已含思考。

### 5.5 工具调用

```json
← {"sessionUpdate":"tool_call","toolCallId":"call_…","name":"run_command","kind":"execute","status":"in_progress",
   "title":"git status","rawInput":{"CommandLine":"git status","WaitMsBeforeAsync":5000,"toolSummary":"…"}}
← {"sessionUpdate":"tool_call_update","toolCallId":"call_…","status":"completed", …,
   "rawOutput":{"output":"…","exit_code":3},"content":[{"type":"content","content":{"type":"text","text":"…"}}]}
```

| 工具 | 输入 | 结果 |
|---|---|---|
| `run_command` | `CommandLine`、`WaitMsBeforeAsync`、`IsDaemon` | `rawOutput {output, exit_code}`。**退出码不为 0 时 `status` 仍是 `completed`**，成败要看 `exit_code` |
| `edit_file` | `Path`、`Target`、`Replacement` | `content` 里有 `{type:"diff", path, oldText, newText}`，两边都是**整个文件** |
| `write_file` | `Path`、`Content`、`Overwrite`，计划另有 `ArtifactMetadata` | 同上 |
| `read_file` | `Path`、`StartLine`、`EndLine` | `rawOutput` 是字符串 |
| `call_mcp_tool` | `ServerName`、`ToolName`、`Arguments` | `rawOutput` 是字符串，失败时 `status` 为 `failed` |
| `ask_question` | `questions[]` | 见第 6 节 |
| `invoke_subagent` | `Prompt`、`Role`、`TypeName` | 立即 `completed`，见 5.6 |

- 没有 `--dangerously-skip-permissions` 时，编辑、写文件、执行命令各发一次 `session/request_permission`，选项是 `allow` 和 `deny`，不回答就一直挂着。
- **agy 发来的请求，id 是字符串**（`"1"`），回复时原样带回。
- 状态可能先 `in_progress`、再 `pending`、再 `in_progress`。
- **首条 `tool_call` 就可能是终态** [2026-12-17 实测]。Neon 一次读 8 个文件，其中 3 个直接在 `tool_call` 上给出 `completed`、`rawOutput` 和 `content`，没有后续 `tool_call_update`。两种消息里的终态和结果要同样处理。
- MCP 工具的说明按需读取：agy 会先用 `read_file` 读 `<gemini-dir>/antigravity-cli/mcp/<服务器名>/<工具>.json`，时间线上会多出这一条。

### 5.6 后台命令与子 Agent [实测]

- **普通后台命令**：`session/prompt` 一直不返回，直到命令结束、agent 处理完结果。
- **常驻命令**（`IsDaemon: true`，如开发服务器）：回合马上结束，命令继续运行，agy 退出时一起结束。
- **子 Agent**：`invoke_subagent` 立即返回，回合保持打开，直到子 Agent 交回结果、主 Agent 说完。客户端看不到子 Agent 自己的工具调用。

所以回合结束以后，没有还要等的后台任务。

### 5.7 错误

| 情形 | 表现 |
|---|---|
| 未登录 | `-32000 Authentication required` |
| 上游瞬时错误 | `agent_message_chunk` 里出现以换行开头的 `⚠ API error (attempt 1): …`，然后 agy 自己重试 [11 月实测] |
| agy 自己的执行错误 | 同样是 `agent_message_chunk`，形如 `⚠ agent executor error: …`，而 `stopReason` 仍是 `end_turn` [实测] |
| 额度用完 | 形态不知道 [未验证]；1.5.32 修过分类 [官方] |

## 6. 提问 [实测]

- **不声明 elicitation 能力**：问题以正文出现，带编号的选项，然后回合结束。用户下一条消息就是回答。
- **`clientCapabilities.elicitation` 里声明 `form`**：agy 发 `elicitation/create` 请求，字符串 id，回合保持打开：

```json
← {"id":"1","method":"elicitation/create","params":{"sessionId":"…","toolCallId":"…","mode":"form","message":"The agent has 2 questions.",
   "requestedSchema":{"type":"object","properties":{
     "q1":{"type":"string","title":"Tea or coffee?","oneOf":[{"const":"1","title":"Tea"},{"const":"2","title":"Coffee"}]},
     "q1_other":{"type":"string","title":"Other",…},
     "q2":{"type":"array","title":"Which fruits?","items":{"anyOf":[{"const":"1","title":"Apple"},…]}},
     "q2_other":{…}}}}}
→ {"id":"1","result":{"action":"accept","content":{"q1":"2","q2":["1","2"]}}}
```

- 单选是字符串，多选是数组，值是选项的 `const`。1.5.32 实测，单选自填只传 `q1_other`，多选可把自填和选项一起传。发送 `{"q1_other":"Cocoa","q2":["1","2"],"q2_other":"Mango"}` 后收到 Cocoa 和 Apple、Banana、Mango。
- 回 `{"action":"cancel"}` 会被当成跳过。
- 提问期间打断：prompt 返回 `cancelled`，提问作废，之后的输入正常。

## 7. 规划模式 [实测]

`set_mode plan` 之后，agy 把计划写成一个文件：一次 `write_file`，`rawInput` 里有

- `ArtifactMetadata: {RequestFeedback: true, UserFacing: true, Summary}`；
- `Path`：`<gemini-dir>/antigravity-cli/brain/<sessionId>/implementation_plan.md`；
- `Content`：计划全文。

然后说一句话、回合结束，等用户。没有专门的「提交计划」事件。切到 `accept-edits` 再发一条同意的消息，它就开始实现，做完还会用同样的方式写 `walkthrough.md`，其中 `RequestFeedback` 为 false。

## 8. 配置、skill 与 MCP

- **规则文件**：从 cwd 向上读 `AGENTS.md`、`GEMINI.md`、`.agents/`，到 git 仓库根为止。**worktree 里的 `.git` 是文件，也能停住**，不会读到上级目录的规则 [实测]。
- **全局配置**：`~/.gemini/` 下的规则、skill、MCP、hooks，以及 `~/.agents/skills/`。
- **隐藏 skill** [实测]：建一个目录，里面放 `.agents/skills.json`，内容是 `{"exclude":["herdr","herdr-coordinator"]}`，用 `--add-dir` 带上，这两个 skill 就不再出现，不用改用户的配置。`exclude` 写文件夹名，不支持通配。
- **MCP**：`session/new` 传入的 HTTP 服务器在第一个 prompt 之前就连好，请求头照带 [实测]。
- 通过 `session/new` 注册的 MCP 调用最多等 180 秒 [实测]，超时返回 `failed` 和 `timed out after 3m0s: context deadline exceeded`。

### 自定义 agent（1.5.32，2026-12-17 实测）

要完全替换系统提示，在 `--add-dir` 指向的目录里写 agent 文件，设 `excludeDefaultComponents: true`，用 `--agent` 选中。使用真实的 `~/.gemini` 也有效。只把确认支持的 `read_file` 和 `run_command` 列进内置工具，未知名字会让首回合报错。图片和打断可用。

MCP 服务器写在文件的 `mcpServers` 中，逐个工具设 `eager: true`。仅通过 `session/new` 传入时看不到工具，两边同时传也会失去直接调用能力。文件里的 `${变量}` 不展开，由设备中继补凭据。`timeoutSeconds` 能超过 180 秒，Vibench 用 690 秒。

每个新进程都要先发一条再取消，包括恢复。只等 MCP 连上、发 `/usage` 或重新设模型都无效。取消前等 100 毫秒和 400 毫秒都成功过。驱动等工具表取完再等 300 毫秒取消，预热后可删掉文件。

创建时的系统提示、MCP 地址和工具名单随会话保存。恢复时重写文件、换 agent 名称都不会更新它们。端口和路径必须保持不变，固定地址实验中新建、恢复、中继重启后恢复各 8 次，首个正式回合都能用工具。恢复时省去文件、`--add-dir` 和 `--agent` 也通过了三组各 2 次检查。

### 斜杠命令在本地展开 [11 月实测]

`/` 在文本开头或空白之后，并且到下一个空白之间正好是广播过的命令名，就会展开，文本中间也算，比如 `Please /plan this`。`/plan,`、`` `/plan` ``、`a/plan`、`/usr/bin` 不展开。

命令包括 `goal`、`compact`、`plan`、`learn`、`browser`、`schedule` 等内置命令和所有 skill 名。用户自己写的照常发送；Vibench 拼的文字里不能出现这种片段。

### 压缩

- 把 `/compact` 当作 prompt 发送就会压缩，返回时完成 [实测]。没有专门的事件，`usage_update` 的 `used` 到下一回合才变。
- 自动压缩有没有事件不知道：把阈值设成 40000，到 38163 都没有触发 [未验证]。

## 9. 模型

`agy models` 每行一个 `ID<TAB>名字`。2026-12-16 本机账号有 20 个 [实测]：

| 模型族 | 档位 |
|---|---|
| `gemini-4-neon`（默认，high）、`gemini-4-hydrogen` | low / medium / high / xhigh |
| `gemini-4-carbon` | low / medium / high |
| `gemini-pro-orchestrator`、`gemini-pro-orchestrator-neon`、`gemini-pro-orchestrator-argon` | ID 不带档位 |
| `claude-opus-5-5`、`claude-sonnet-5-5` | low / medium / high |

模型会换，不要写死。档位按末尾的 `-low`、`-medium`、`-high`、`-xhigh` 拆，`gemini-pro-orchestrator-neon` 这样的结尾不是档位。

## 10. 额度

尚未见过额度耗尽的真实报文。主会话遇到这类错误时保留原文，等用户点重试，不自动等待额度恢复。

`agy usage --json` 不消耗额度 [实测]，数据在 `command.data.groups[].buckets[]`：

| `id` | 含义 |
|---|---|
| `gemini-5h`、`gemini-weekly` | Gemini 各模型共用 |
| `3p-5h`、`3p-weekly` | Claude 等第三方模型共用 |

每个有 `remaining_fraction`（0–1）和 `reset_time`（UTC，没用过时没有）。

## 11. 会话数据

在 `<gemini-dir>/antigravity-cli/` 下：`conversations/<会话 ID>.db`（空会话约 0.4 MB）、`brain/<会话 ID>/`（计划和对话记录）。恢复靠它们，不要在会话结束时删。

`agy conversations clean --yes <ID>…` 按 ID 删除，加 `--dry-run` 先看 [实测]。用户自己的 `~/.gemini` 里的会话是用户的历史，Vibench 不清理。

## 12. 网络与代理

- **没有代理变量时直连，在本机能用** [实测]：这次的 ACP 会话都去掉了代理变量，登录、模型目录和推理都正常；`agy models` 也单独测过。
- **launchd 里也能直连** [实测，2026-12-16]：用户域的 LaunchAgent，环境里没有代理变量，`agy models` 取到目录，会话开起来并答完一句。
- **Atlas 正式环境** [实测，2026-12-16，live `4ccae92d`，Issue #126]。launchd 启动的 Dispatcher 在设备页显示 Antigravity 1.5.32 已登录。未另设 `agy_proxy`，观察到 agy 进程连接目标端口 443。`gemini-4-neon-low` 回答 6 乘 7 等于 42，执行 `/usr/bin/uname -s` 返回 `Darwin`，退出码 0，未遇到隐私授权阻塞。这里只验证应用层连接，不判断系统网络是否转发流量。
- **本机的「直连」其实经过 TUN** [实测]：Atlas 上的代理软件接管了全部流量（`utun5`，`daily-cloudcode-pa.googleapis.com` 解析成 `198.18.x.x`）。没有这层 TUN 的机器上能不能直连没有测过；不能的话设 `agy_proxy`。
- **第一个模型请求偶尔卡住** [实测，同一天下午]：连接正常，但等 44 秒、66 秒才被断开（`EOF`），agy 自己重试后成功；还有一次等了 4 分钟以上，没有断开也没有重试。期间 ACP 上没有任何消息，只能打断后重发。原因在网络还是上游没有查明。
- agy 遵守 `HTTPS_PROXY` / `HTTP_PROXY`，代理不通时不会改成直连 [11 月实测]。
- 会连 `daily-cloudcode-pa.googleapis.com`、`aicode.googleapis.com`、`oauth2.googleapis.com`、`www.googleapis.com` [11 月实测]。

## 13. 测试时的注意事项

- 不改 HOME；用临时的 `--gemini-dir` 和临时 cwd。
- 不加 `--gemini-dir` 的实验会在用户的历史里留下会话，用完按 ID 删。
- prompt 消耗订阅额度，真实检查要数着次数。
- macOS 的 `pgrep -f`，模式以 `-` 开头时什么都匹配不到，也不报错。
- 对比两次结果之前先看版本。

## 14. 还没测过的

1. 额度用完时的错误，以及它出现在哪个调用里。
2. 提问挂几个小时以后再回答。
3. 自动压缩有没有事件。
4. dev、live 和用户自己的 agy 同时使用一个 `~/.gemini`。

## 15. 资料

- 官方：[FAQ](https://antigravity.google/docs/faq)、[ACP](https://antigravity.google/docs/ide/extensions/acp)、[changelog](https://antigravity.google/docs/changelog)、[CLI 参考](https://antigravity.google/docs/cli/reference)、[定制与发现](https://antigravity.google/docs/customization-discovery)、[全站页面列表](https://antigravity.google/llms.txt)
- ACP 规范：[session setup](https://agentclientprotocol.com/protocol/session-setup)、[prompt turn](https://agentclientprotocol.com/protocol/prompt-turn)、[tool calls](https://agentclientprotocol.com/protocol/tool-calls)
- 2026-12-16 的实验：`tmp/2026-12-16-agy-integration/lab/`，`acp.ts` 是最小的客户端，`out/*.jsonl` 是逐条报文。不进版本库
