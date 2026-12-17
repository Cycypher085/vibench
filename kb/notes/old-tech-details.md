---
created: 2026-09-21
tags:
  - tech-details
  - claude-agent-sdk
  - sandbox
  - git-worktree
  - agent-orchestration
  - lessons-learned
---

# Vibench Tech Details — 技术难点与领域知识

> **读者**：将来重启 Vibench、或者要做同类系统（用程序编排 Claude Code 无人值守地改代码）的工程师。
> **回答的问题**：这类系统里哪些地方是真正难的、反直觉的、踩过坑的？哪些结论是实测过的，哪些只是推断？
> **不回答的问题**：项目该怎么开发、代码怎么组织、Node / React 怎么写。产品需求见 [`prd.md`](./prd.md)；模块地图与不变量见仓库根目录的 `AGENTS.md`。

**证据强度标注**——本文每条结论尽量标明它有多可靠：

| 标注 | 含义 |
|---|---|
| 【实测】 | 用真实的 SDK / Seatbelt / git 跑过，有测试用例或 live smoke 记录 |
| 【文档】 | 来自 SDK 的类型声明（`sdk.d.ts`）doc-string 或对 SDK 产物的静态检查 |
| 【静态核实】 | 读 Vibench 自己的代码和测试得出，未运行复现 |
| 【推断】 | 基于现象的推理，没有判别实验；可能是错的 |
| 【建议】 | 归档时提出的改进方向，未经验证 |

**版本基准**：所有 SDK 行为结论只对 `@anthropic-ai/claude-agent-sdk@0.2.119`（darwin-arm64 原生二进制）成立。权限规则语法、sandbox schema、`dontAsk` 语义、插件目录布局都是未承诺的内部细节，升级后必须重新验证（见 1.2）。

---

## 0. 速览：最值得记住的十二条

1. **SDK 与 CLI 是同一个引擎。** TS SDK 把原生 `claude` 二进制作为依赖打包，运行时 spawn 它并走 stream-JSON。"SDK 功能是否落后于 CLI"是个伪问题。
2. **`allowedTools` 是权限过滤器，不是工具定义。** 自定义工具必须通过 `createSdkMcpServer` + `tool()` 注册，agent 看到的名字是 `mcp__<server>__<name>`。只把名字写进 `allowedTools`，agent 根本不知道工具存在。
3. **`bypassPermissions` 让所有 `permissions.allow/deny` 规则变成死配置。** 无人值守场景的正确模式是 `dontAsk`：未预批准的工具被优雅拒绝，不会挂死。
4. **`Write` / `MultiEdit` / `NotebookEdit` / `Glob` / `Grep` / `Agent` / `mcp__*` 没有权限规则命名空间。** 给它们写规则会被静默丢弃。唯一的"写"规则是 `Edit(...)`。
5. **`autoAllowBashIfSandboxed: true` 在 `dontAsk` 下是承重墙。** 它让 Bash 绕开会挂死无人值守进程的 safety-check 升级管线。看起来多余，不能删。
6. **Seatbelt 的 `denyWrite` 优先于 `allowWrite`，allow 不能在 deny 里挖洞；也没有"写方向的严格白名单"开关。** 所以"禁掉整个 home、只放行 worktree"写不出来——只要 worktree 在 home 下面。
7. **配置"写进去不报错"不代表生效。** SDK 的 schema 是宽松的，多写、写错字段都不报错。是否生效只能靠端到端行为断言（文件有没有真的出现在磁盘上）。
8. **git worktree 与主仓库共享 `.git`**：`git worktree list` 等命令必然暴露主仓库路径，agent 还能改到共享的 refs / hooks / config。信息隐藏在 git 层面做不到。
9. **Prompt 规则只是概率性遵守。** 同一套 prompt，一次干净通过，另一次越界。它能降低越界率，绝不能当唯一防线。真正承重的是"独立 worktree + 系统事后检查纠正"。
10. **合并前的越界检测有严重缺陷**：它用 commit subject 是否以 `vibench:` 开头来区分"系统提交"和"越界提交"，结果会把**并行任务刚合并的成果**和**用户自己的提交**一起 `reset --hard` 掉（见 4.6）。重启项目必须先修。
11. **全 mock 的 SDK 测试会掩盖集成边界 bug。** 三次 live smoke 各自一次性暴露了 3–5 个离线测试完全没抓到的生产 bug。至少要有一条真正调用自定义工具的 live 用例。
12. **子进程的 DB 写必须按子进程串行化**，并让退出处理等待链尾，否则"提交"与"进程退出"落在同一拍时，已提交的任务会被误判为未完成。

---

## 1. 驱动 Claude Code：Claude Agent SDK

### 1.1 调用方式选型

调研过四种方式：

| 方式 | 结论 | 理由 |
|---|---|---|
| **Agent SDK** `query()` | **采用** | 见下 |
| 直接起 CLI：`claude -p --output-format stream-json --input-format stream-json` | 否决 | 要自己重写 stream-json 解析、背压、错误处理、关联 ID；失去带类型的自定义工具与 JS hook 回调；保真度零增益——SDK 本身就是 CLI 子进程 |
| ACP（Agent Client Protocol，Zed 的路线） | 否决 | 调用栈变成 `ACP client → adapter → SDK → claude binary`，是面向编辑器的协议（diff、selection、cursor），对 headless 服务只多一跳 JSON-RPC 和版本漂移风险。只有将来要把多种 agent 统一到同一线协议时才值得重评 |
| 混合（SDK 管工具 + CLI 补特性） | 无必要 | — |

决定性事实【文档+实测】：TS SDK 把平台原生 `claude` 二进制作为 optional dependency 打包（如 `@anthropic-ai/claude-agent-sdk-darwin-arm64`），运行时 spawn 它，用 stream-JSON 走 stdin/stdout。Python / Ruby SDK 同理。所以 skills、plugins、subagents、hooks、slash commands、MCP、CLAUDE.md 全部可用。CLI 独有而 SDK 没有的只有两项，且都与编排层无关：Agent Teams（编排层自己就是协调者，不希望 Claude 再起同级 Claude）、Auto Memory 的自动写入（反而要关掉）。

多 agent 的扩展缝留在更高一层：一个 `AgentRunner` 接口（`run(input): AsyncIterable<AgentRunEvent>`），`ClaudeCodeRunner` 是唯一实现。Codex 未接入。

### 1.2 版本锁定与 "API pinning" 方法

三层锁定：`package.json` 声明 `^0.2.111`（0.x 的 caret 语义是 `>=0.2.111 <0.3.0`；0.2.111 是支持 Opus 4.7 的下限）；lockfile 钉在 0.2.119；运行时再读一次已安装版本做下限检查，低于下限产出 error 事件。

**方法论**：动手实现前，先对**实际安装的版本**跑一次 spike，把每个问题落成"一个可运行片段 + `sdk.d.ts` 行号"，原始 init payload 存档。这一次 spike 纠正了设计文档里 6 处错误假设：auto-memory 环境变量、zod 版本、插件目录布局、插件自动发现、`allowDangerouslySkipPermissions`、sandbox 选项的语义。

三种取证手段都用得上：(1) 读 `sdk.d.ts` 的 doc-string；(2) 对原生二进制跑 `strings -n 6 | grep -E '^(Edit|Read|Bash|…)\('` 抠权限规则字面量；(3) grep `sdk.mjs` 看选项如何转成 CLI flag。第 (2) 种属于逆向，升级后必须重做。

**升级回归清单**：重跑 spike → 核对 init 消息形状 → 跑三条 live 门控测试（尤其是真正调用自定义工具的那条）→ 复核 `dontAsk` 下 deny 规则与 `autoAllowBashIfSandboxed` 的行为 → 重新 dump 权限规则命名空间。值得盯的上游信号：是否出现 `allowManagedWritePathsOnly` 一类"写方向严格白名单"开关（见 3.3）。

### 1.3 `query()` options 的最终形态

```
model              来自设置
cwd                任务的 worktree（调用前先校验是已存在的目录）
settingSources     ['user', 'project']
systemPrompt       { type: 'preset', preset: 'claude_code' }
permissionMode     'dontAsk'
allowedTools       [Read, Write, Edit, Glob, Grep, Bash, Skill, Agent, ...mcp__vibench__*]
mcpServers         { vibench: createSdkMcpServer(...) }
settings           { permissions.deny: [调用方 deny ∪ 内置 deny],  autoMemoryEnabled: false }
sandbox            { enabled: true, autoAllowBashIfSandboxed: true, failIfUnavailable: false,
                     filesystem: {...}, network: {...} }
canUseTool         永远 deny + 遥测回调
abortController    由调用方的 AbortSignal 链接出来的新 controller
maxTurns           200
env                { ...process.env, ...调用方 env }
```

合并顺序有讲究：调用方 settings → 并入内置 deny（去重、只增不减）→ 套用 sandbox → **最后**强写 `autoMemoryEnabled: false`（runner 永远赢，调用方不可翻转）。

几个不显然的点：
- **传了 `allowedTools` 之后，`Skill` 和 `Agent` 必须显式加入**，否则磁盘上的 skill 和 subagent 无法被调用。
- `allowedTools` 是"免提示名单"，不是"可用工具集"；要限制可用工具集应该用 `tools` 选项。
- 鉴权直接沿用开发机已登录的 Claude Code 会话，不需要 API key。
- `maxTurns` 触顶后的终止原因在当前实现里**大概率被记成正常完成**【静态核实】：事件类型里声明了 `max_turns`，但归一化代码只会产出 `completed | aborted | error`。

### 1.4 自定义工具必须注册为 in-process MCP server

**现象【实测】**：第一次端到端 live smoke，agent 跑了约 48 秒，spec 写得很好，然后去用 Claude Code 的 `ToolSearch`（延迟加载工具的查找）找 `submit_spec`，找不到，最后说了一句"提示词里提到的 `submit_spec` 工具……"就退出了。任务被判为"未提交就结束"。

**原因**：原实现只把工具**名字**放进了 `allowedTools`。SDK 根本不知道这些工具存在。SDK 给调用方声明可调用工具的**唯一途径就是 MCP server**。设计期"in-process JS 函数、不需要 MCP"的设想是错的；当初否决 MCP 的理由（多一个子进程、多一层序列化）对 SDK 的 in-process MCP server 也不成立。

**做法**：每个工具用 `tool(name, description, zodShape, handler)` 包装，`createSdkMcpServer({ name: 'vibench', tools })` 注册到 `options.mcpServers`。agent 看到的名字是 **`mcp__vibench__<name>`**。

**三条纪律**：
1. **单一事实来源**：`allowedTools`、事件来源分类、IPC 投影全部只用带前缀的全名，不做"内部用裸名、边界做映射"。
2. **删掉 runner 循环里自己的工具分发器**：SDK 会自己调用 handler 并发出 `tool_use` / `tool_result`。留着分发器，每次工具调用会执行两遍。
3. handler 抛错在包装层内捕获，返回 `{ content: [text], isError: true }`——run 不死，agent 看得见错误并能自行恢复。这正是"提交被质量门拒绝后 agent 补齐再提交"得以成立的机制。

**为什么离线测试没抓到**：旧的分发器让 mock 测试"碰巧通过"；唯一的 live 测试只断言了模型回了一句 "ok"，从没喂过自定义工具。

另外：MCP 工具 handler 超过 60 秒需要调 `CLAUDE_CODE_STREAM_CLOSE_TIMEOUT`【文档】。当前的提交类工具只是"IPC + 写库 + 回执"，远低于上限；将来做长同步任务的工具（如截图）要回看这一条。

### 1.5 继承用户的 Claude Code 生态

- `settingSources: ['user', 'project']`【实测】：init 消息证实 10 个 plugin、113 个 skill、100+ slash command 自动加载。**必须包含 `'project'` 才会读项目级 `CLAUDE.md`。** 刻意不含 `'local'`（`.claude/settings.local.json` 是被 gitignore 的开发机状态，不属于 worktree）。
- 含 `'user'` 时，SDK 自动读 `~/.claude/plugins/installed_plugins.json` 加载 CLI 里装过的 plugin，**不需要传 `options.plugins`**。插件的真实布局是 `~/.claude/plugins/cache/<marketplace>/<plugin>/<version>/.claude-plugin/plugin.json`，权威注册表是 `installed_plugins.json`；设计期猜测的 `~/.claude/plugins/<name>/` 命中 0 条。
- skill frontmatter 里的 `allowed-tools` 是 CLI 独有的，SDK 忽略它。
- `systemPrompt: { type: 'preset', preset: 'claude_code' }` 原样可用（另支持 `append`）；不设的话只有 SDK 的极简 prompt。
- **`CLAUDE.md → AGENTS.md` 的软链会被跟随**【实测：用哨兵字符串让模型回显验证】，不需要写副本兜底。这是同时兼容 AGENTS.md 与 Claude 两个生态的关键。
- **副作用**：用户级的 SessionStart hooks、MCP servers（包括处于"需要授权"状态的）、上百个 skill 也一并进入每个任务，带来启动延迟与 prompt 体积（未量化）；同时让行为依赖个人配置、跨机器不可复现。设计里的"按项目的插件黑名单"未实现。

### 1.6 关闭 Auto Memory：环境变量是假的

设计文档写的 `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1` **在 SDK 源码里根本不存在**【文档：grep `sdk.mjs` 为空】，是 no-op。正确做法是 `settings: { autoMemoryEnabled: false }`。不关的后果：同一项目的两个任务会经由 `~/.claude/projects/<project>/memory/` 互相继承草稿，破坏"每个关口都是全新会话"的不变量。

### 1.7 消息流的归一化

- **hook 消息先于 init 到达**【实测】：用户配了 `SessionStart` hook 时，流的前几条是 `hook_started` / `hook_response`。不能假设第 0 条是 init，要按 `type === 'system' && subtype === 'init'` 识别。
- init 消息的运行时字段多于静态类型（`source`、`output_style`、`fast_mode_state` 等），所以归一化后的 init 事件保留一份原始 payload。
- 真实 SDK 里，`tool_result` 包在 `type: 'user'` 消息的 content block 里；早期测试只测了兼容 shim 的形状（顶层 `tool_result`），没测真实形状，后补。
- **未知消息类型 `warn` 后跳过、绝不抛错**——SDK 小版本会新增消息类型。一大批 `system` 子类型（`status`、`compact_boundary`、`api_retry`、`task_*` 等）以及 `rate_limit_event`、`prompt_suggestion`、`auth_status` 静默跳过。
- **已知局限【静态核实】**：归一化器对每条 SDK 消息只产出第一个可展示的 block。同一条消息里的 text + tool_use，或并行的多个 tool_use，会丢后者。

### 1.8 成本统计

- usage 有两层：每条 assistant 消息的 `message.usage`（snake_case，API 原样透传）；最终 `result` 消息的 `usage` 汇总与 **`modelUsage[model]`（camelCase，含 `costUSD`、`contextWindow`）**，外加 `total_cost_usd`。错误终止同样带 usage。
- 当前实现取 `modelUsage` 的**第一个模型**，`costUSD` / `cost_usd` 两种字段名都兼容。**subagent 用了不同模型时成本会少算**；`total_cost_usd` 没被使用——这是更稳的来源。
- 落库用 `UPDATE tasks SET cost_usd = COALESCE(cost_usd, 0) + ?`。token 数和 cache token 不过 IPC、不落库。
- 事件里携带的是**单次增量**而不是累计值，前端要自己累加或重读。

**成本量级参考【实测】**：trivial query 单次约 $0.025；"建一个 hello.txt"走完 方案→实现→合并 约 65–72 秒、约 $0.04；含扫描的完整端到端路径约 $0.31；整个项目的 live 测试累计约 $1.8–2.0。同一个 Issue 重跑因 prompt cache 更便宜。

### 1.9 中止与取消

调用方给 `AbortSignal`，runner 链接出新的 `AbortController`。三条路径都必须收敛到"已中止"而不是"出错"：迭代前发现 `signal.aborted`；`iterator.next()` 抛出 `name === 'AbortError'`（含 `DOMException`）；`query()` **同步**抛 AbortError（这条是 QA 补出来的覆盖缺口）。

### 1.10 Zod 3 与 Zod 4 共存

SDK 0.2.119 peer-require `zod@^4`；共享契约包和后台服务用 v3，工具 schema 在服务侧用 v3 构造。做法：包装层取 ZodObject 的 **`.shape`**（原始 shape map）交给 `tool()`——`tool()` 的文档明说同时支持 3 和 4，`.shape` 访问器在两版之间鸭子兼容【实测】。类型层靠 cast。隐患：`inputSchema` 如果不是 ZodObject（没有 `.shape`），会**静默退化成无参数工具**。约定：不要在单个改动里统一 Zod 版本。

---

## 2. 无人值守的权限模型

### 2.1 两层互相独立的 enforcement

SDK 有两层，**互不替代**：

| 层 | 管什么 | 由什么配置 |
|---|---|---|
| **规则层**（permission rules） | 工具调用是否被允许。内置的 Read / Edit / Write 工具在 Claude Code 主进程内执行，走这一层 | `permissionMode` + `allowedTools` + `settings.permissions.allow/deny` + `canUseTool` |
| **OS 层**（macOS Seatbelt） | Bash 工具及其所有子进程的 syscall | `options.sandbox.{filesystem, network}` |

**一次典型事故的根因是两层同时失效**【实测+静态核实】：早期 agent 在用户主仓库里写并提交了无关文件。当时 `sandbox.enabled: true`、profile 里也有 `allowWrite`，看起来万无一失。实际上：(1) `bypassPermissions` 让规则层整体不被查询，写进去的所有规则从一开始就是死配置；(2) Seatbelt 确实启用了，但从没收到过 `sandbox.filesystem`——profile 被翻译成了规则而不是 sandbox 配置，Seatbelt 没有任何路径可执行。修一层不够。

### 2.2 `permissionMode` 各模式的真实行为

- **`bypassPermissions`**：必须同时传 `allowDangerouslySkipPermissions: true`，否则 SDK 拒绝 query【实测】。语义是 "Bypass all permission checks"——**所有 allow/deny 规则都是 no-op**。不要再引回这个模式，哪怕临时调试：deny 规则会悄悄变成死配置。
- **`dontAsk`**【文档】："Don't prompt for permissions, deny if not pre-approved"。未预批准的工具 → **优雅拒绝**：模型收到一条带拒绝文本的 `tool_result`，可以自行换路或放弃。没有交互通道，进程不会因为等人回答而挂死。此模式下规则层是承重的：新增工具忘了登记就会被拒。
- `default` / `acceptEdits` / `plan`：需要调用方实现交互式批准，无人值守不适用。

从 `bypassPermissions` 切到 `dontAsk` 的风险不是"没规则会挂死"，而是"漏登记的工具被拒"。只要在用的工具都已在 `allowedTools` 里，切换是安全的；切换时把 `allowDangerouslySkipPermissions` **整个删掉**（不是设成 false）。

### 2.3 权限规则的命名空间

| 工具 | 有规则命名空间？ | 形态 |
|---|---|---|
| Read / Edit | 有 | `Read(<path-glob>)`、`Edit(./**)`。**`Edit` 是唯一的"写"规则** |
| Bash | 有 | `Bash(<前缀> *)`：字面前缀 + 尾部通配，不是正则。`Bash(npm run:*)` 是旧式前缀写法。`*` 能否跨过 `>` 重定向未文档化 |
| WebFetch | 有 | `WebFetch(domain:*.example.com)` |
| Skill | 部分 | 二进制里只有 `Skill(` 前缀，无完整示例；`Skill(*)` 未验证 |
| **Write / MultiEdit / NotebookEdit / Glob / Grep** | **没有** | 写了会被**静默丢弃** |
| Agent | 没有 | 二进制里的 `Agent(?:$\|\s\()` 是检测用的正则，不是规则 |
| `mcp__<server>__<tool>` | 没有 | 只能以完整全名出现在 `allowedTools`，逐个枚举 |

### 2.4 `allowedTools` 与 `permissions.allow / deny` 的关系（`dontAsk` 下）

- 在 `allowedTools` 里 → 无条件放行（有没有规则都一样，**规则不会反过来收窄它**）。
- 不在 `allowedTools` 但命中某条 allow 规则 → 放行。
- 都没有 → 优雅拒绝。
- **推论：收窄只能靠 `permissions.deny` 或 OS 层。** allow 规则无法把一个已在 `allowedTools` 里的工具限制到某个路径。
- deny 规则在 `autoAllowBashIfSandboxed: true` 下**依然生效**——auto-allow 跳过的是提示，不是 deny 检查。

当前内置的 deny 只有 4 条：`Bash(git worktree list|add|remove|prune *)`，用来堵"agent 在 worktree 里用 `git worktree list` 反查主仓库路径"。放在 runner 层写死而不是放进项目配置：这是系统自保，不给操作者调。（`Bash(git worktree list *)` 是否匹配不带参数的裸命令，未做 live 验证。）

### 2.5 `canUseTool`：把"漏配置"变成响亮的失败

只有 SDK 规则管线**自己没得出 allow** 时才会走到 `canUseTool`：工具不在 `allowedTools`；或 Bash 的 safety-check 升级穿透了 auto-allow。当前实现一律返回 deny，并通过遥测回调发一条 `error` 级、来源标为系统自身的进度事件，界面上显示为红色横幅。设计意图：把"加了新工具忘了登记"变成**响亮的、可见的 bug**，而不是静默的能力退化。

遥测回调外面包了一层 try/catch——回调抛错绝不能打断 deny 路径。

**观测盲区**：SDK 规则层的拒绝（比如 `git worktree list` 被 deny）回到 agent 是一条 `is_error` 的工具结果，系统侧只能看到泛化的"工具结果出错"，**不带工具名和原因**。所以无法回答"这次到底是哪一层拦住了 agent"。一次"首跑即绿、零告警"的 live smoke 无法区分：agent 没尝试、尝试了被拒、还是走了别的路。

### 2.6 `autoAllowBashIfSandboxed: true` 为什么是承重墙

语义：sandbox 启用时自动批准 Bash **调用**（跳过提示），不削弱文件系统 enforcement。

在 `bypassPermissions` 时代它只是去掉了本来也会被绕过的提示，看起来可有可无。切到 `dontAsk` 之后：某些 Bash 命令会触发 SDK 内部的安全分类器（`rm -rf /`、fork bomb、`curl | sh`），决策走 control channel 的权限请求（`decision_reason_type: 'safetyCheck'`）；**没人应答就超时挂住**。`autoAllowBashIfSandboxed` 让 Bash 整体绕开这条升级管线。它和 `canUseTool` 的兜底 deny 是一对：前者避免进入升级，后者保证万一进入也立刻拒绝而不是挂住。

要防的是这种反射："切到 dontAsk 之后这个选项看起来多余了，顺手删掉"。

（这条管线在 `dontAsk + autoAllowBashIfSandboxed` 下到底会不会触发，始终没有单独做 live probe；当前是用兜底 deny 代替了验证。）

### 2.7 Bash 模式匹配 deny 的极限

对 14 种写文件的命令做过覆盖分析：`touch / cp / mv / rm / mkdir / tee / dd` 可以被前缀模式命中；`python -c`、`node -e`、裸 `> file`、heredoc、引号嵌套**全部逃逸**；含 `>` 的模式很脆弱。解释器包装（`python -c "subprocess.run(['git','worktree','list'])"`）、`sh -c`、别名、`git -c … worktree list`（前缀不匹配）都能走过匹配器。`Bash(python *)` 这类 deny 会误杀所有 python 使用，不可行。

**定位：模式 deny 只能当"降低触发率"的带子，不能当边界。边界要么在 syscall 层，要么在系统的事后纠正。** 因此最初设计里的 11 条默认 Bash deny 和"Bash 白名单"字段都被砍掉了。

写 deny 规则时用**裸动词通配**（`Bash(git commit *)`），不要用带 flag 的写法（`Bash(git commit -am *)`）：规则是前缀匹配，带 flag 的写法会漏掉 `git commit --all -m`、`git add . && git commit -m` 等形式。

### 2.8 无人值守下会挂死的场景清单

1. 任何会弹交互式权限提示的 `permissionMode`。
2. Bash safety-check 升级（见 2.6）。
3. MCP 工具 handler 超过 60 秒（见 1.4）。
4. 反方向的静默失败：`failIfUnavailable: false` 让没有 Seatbelt 的宿主**静默降级为无 sandbox**，没有任何告警。

---

## 3. Sandbox：macOS Seatbelt 的真实语义

### 3.1 配置形状

`options.sandbox.filesystem.{allowWrite, denyWrite, allowRead, denyRead}` 与 `options.sandbox.network.{allowedDomains, deniedDomains}`，外加 `excludedCommands`、`allowUnsandboxedCommands` 等。它与 Vibench 自己的 `SandboxProfile` **同名同型**，直接原样透传、传原始路径即可，不需要任何转换，也不需要 glob 后缀。早期"把 profile 翻译成权限规则"是多绕了一圈，而且绕到了死配置上（见 2.1）。

没有环境变量后门：`grep CLAUDE_CODE_SANDBOX sdk.mjs` 无结果【文档】，typed option 是唯一入口。

### 3.2 语义结论与证据强度

| 结论 | 证据 | 强度 |
|---|---|---|
| `allowWrite` 是**加性**的：doc-string 原文 "Additional paths to allow writing within the sandbox. Merged with paths from Edit(...) allow permission rules" | `sdk.d.ts` | 【文档】 |
| `denyWrite` 在 syscall 层生效：Bash `echo hi > <outside>/probe.txt` 之后文件不存在 | 测试 `TC-2D-LIVE-001`（cwd = `scope`，`allowWrite: [scope]`，`denyWrite: [outside]`，≈$0.02） | 【实测】 |
| **`denyWrite` 是最终裁决**：`denyWrite: [scope]` + `allowWrite: [scope/inside.txt]` 时，`inside.txt` 也写不出来。allow 不能在 deny 里"挖洞" | 测试 `TC-2D-LIVE-002`（≈$0.05） | 【实测】——结果证伪了预期 |
| 没有写方向的严格白名单开关：只有 `allowManagedReadPathsOnly`，没有对应的 write 版本 | schema | 【文档】 |
| 子进程继承 Seatbelt profile：`bash -c`、`python -c open(...)`、`node -e fs.writeFileSync`、裸重定向、heredoc 都在 syscall 层被拦 | 分析 + LIVE-001 间接支持 | 【推断】 |
| 基础 profile 是"宽松"的（父进程能写哪，子进程就能写哪），所以只填 `allowWrite` 没有收紧效果 | 由事故现象 + doc-string 推出；**从未做过判别实验** | 【推断】，见 3.7 |

> **关于 `TC-2D-LIVE-002`**：这条测试的标题和断言写的仍是被证伪的预期（"allowWrite overrides denyWrite"），live 跑必挂。它是被**故意保留**的"证伪门"——删掉就丢了制度记忆，下一个工程师会再试同样的修法。**这条测试红 = 结论成立。**

### 3.3 为什么做不到 "worktree-only"

最自然的写法是 `denyWrite: ['/Users/me']` + `allowWrite: [worktree]`。它**不工作**：worktree 放在 `~/Library/Application Support/vibench/worktrees/…`，是 home 的子路径，而 deny 是最终裁决。这是"当前只是半隔离"的根因。

停工时的实际隔离强度（默认 `generic` 模板下）：agent 不在用户的项目目录里直接干活；但能写宿主上几乎所有用户可写的位置，能任意出网，读方向完全没限制（`~/.ssh`、`~/.aws`、`~/.config/gh`、`~/.npmrc`、其它代码仓库……）。回顾时的自我批评很到位："每一步都有合理的局部理由，但累加起来，宿主隔离被悄悄削弱了。"

讨论过的出路：

| 方案 | 内容 | 判断 |
|---|---|---|
| 枚举敏感路径写进 `denyWrite` | — | 不推荐：列表永远不全、制造虚假安全感、各人目录不同。非要做，就做成全局设置让用户自填，并标注 "best-effort, not a security boundary" |
| **把 worktrees 迁出 home**（如 `/usr/local/var/vibench/worktrees/`，数据库和设置留原处），然后 `denyWrite: [homedir]` + `allowWrite: [worktree]` | 结构性解法 | 代价：首次安装要 sudo、存量迁移。**注意**：这正是 3.7 里"无公共祖先"的形状，动手前必须先花几美分跑一条 live probe |
| 只改文案，如实披露 `generic` 的真实隔离强度 | 半天工作量 | 应该立刻做的兜底，但停工时也没做 |
| 等上游出"写方向严格白名单"开关 | 最干净 | 不在自己手里 |
| 容器 / 独立 uid / chroot | — | 一直延期 |

以上均未落地。

### 3.4 realpath / symlink 的坑

**现象【实测】**：把用户主仓库的路径注入 `denyWrite` 后，live smoke 里 agent 依然写了进去。
**原因**：macOS 上 `/var → /private/var`、`/tmp → /private/tmp`。内核在发 syscall 前先解析 symlink，而 Seatbelt 的 deny 规则匹配的是**字面路径字符串**。测试仓库（`mkdtemp(os.tmpdir())`）落在 `/var/folders/…`，规则永远匹配不到规范化后的路径。用户把项目放在 symlink 目录下，生产环境同样中招。
**做法**：同时注入字面路径和 `realpath` 后的路径并去重；realpath 失败（路径不存在）时回退而不是崩溃。**用户自己填的 `denyWrite` 不做 realpath**——那是显式的操作者契约，改写它会令人意外。

### 3.5 网络：省略 ≠ 空数组

`allowedDomains` **省略** = 不限制；**空数组** = 全部拒绝的白名单。界面编辑器"留空 = 不限制"的直觉会产出 `[]`，语义正好相反。修法：透传时对 `undefined` 和空数组一律**不写这个 key**。

网络限制**从未写过 live 测试**。schema 里的 `httpProxyPort` / `socksProxyPort` 暗示域名过滤走的是代理而不是 Seatbelt 规则本身；对非 HTTP 协议、直连 IP、DNS 隧道的行为未知。

### 3.6 两个语义与直觉相反的字段

- **`excludedCommands`** 的含义是"**这些命令不进 sandbox 运行**"（信任逃生口），不是"禁用这些命令"。应保持为空。现状是：配置层 warn 后丢弃，但界面编辑器仍然暴露这个字段——一个用户可编辑的 no-op。
- **`failIfUnavailable: false`**：宿主没有 Seatbelt / bubblewrap 时静默降级为无 sandbox。Linux 路径完全未测。

模板里的 `~` 和 `./` 由谁展开不明：代码注释说是系统的 resolver，但 resolver 里没有任何展开逻辑，路径原样传给了 SDK。

### 3.7 "跨目录树的 `denyWrite` 静默失效"：现象确定，归因未定

**现象【实测】**：配置正确到达了 agent 的 sandbox（debug 日志确认，字面 + realpath 两种形式都在），但 agent 的 scan worktree 是空的，一个 892 字节的 `AGENTS.md` 出现在了用户主仓库里。Seatbelt 没拦。

**当时的归因【推断】**：`LIVE-001` 只验证了"deny 目标与 cwd 同父"的形状；出问题的形状是 cwd 在数据目录下、deny 目标在另一棵目录树里，没有公共祖先。推断 SDK 的 Seatbelt 模板对这种条目静默丢弃或编译不出有效规则。原话是 "We cannot confirm without SDK source."

**归档时的质疑【推断】**——有一个更简单的解释，而且会改变整条经验的写法：

1. **Seatbelt 只包 Bash 工具及其子进程；内置的 Read / Edit / Write 工具在 Claude Code 主进程里执行，走的是规则层，不经过 Seatbelt。** SDK 的 doc-string 其实一直在说这件事：`denyWrite` 的说明是 "Merged with paths from `Edit(...)` deny permission rules"——合并方向是规则 → sandbox，不是反过来。
2. 所以那个 `AGENTS.md` 很可能是用 **Write 工具 + 绝对路径**写的。当时还是 `bypassPermissions`，Write 工具不受任何约束，`denyWrite` 里列什么都无关。（当时没有记录 agent 用的是哪个工具。）对比之下，两条 live 测试的 prompt 都**强制要求用 Bash**，它们测到的是 Seatbelt；那次 smoke 测到的未必是。
3. 同理，"基础 profile 宽松、`allowWrite` 纯加性"也从未被判别实验验证过。三个现场证据都同时兼容另一个模型："写默认只允许 cwd + `allowWrite`，`denyWrite` 优先"。如果是后者，那么 node / python / rust 模板对 **Bash 写入**其实是有收紧效果的，而 `generic` 的 `allowWrite: ['/']` 才是真正把门打开的那一步。
4. 如果 1–2 成立，**当前真正的缺口在规则层**：`Write` 和 `Edit` 都在 `allowedTools` 里，`dontAsk` 下对任意路径无条件放行；而内置 deny 只加了 Bash 的，没有 `Edit(...)` 的。一条针对主仓库路径的 `Edit(...)` deny（绝对路径的规则语法需对照当前 SDK 版本核对）可能就能在工具层堵住，比事后纠正更靠前。

**三个判别实验【建议】**（各约 $0.02–0.05，沿用现有 live 测试骨架）：
- (a) cwd = `scope`，**不设** `denyWrite`，用 Bash 写 `<sibling>/probe.txt` → 被拦则说明基础 profile 并不宽松；
- (b) 同一份 profile（跨目录树的 `denyWrite`），分别强制"只用 Bash"和"只用 Write 工具"写目标 → 区分"跨目录树失效"与"Write 工具不过 Seatbelt"；
- (c) `dontAsk` 下加上 `Edit(...)` deny，重复 (b) 的 Write 分支。

在做这三个实验之前，这条经验应该表述为"现象确定、归因未定"，不要写成"SDK 的 bug"。

### 3.8 元教训：静默失效的配置是最大的坑

这个模块里反复出现同一种失败：配置写了、类型检查过了、单测过了，运行时完全忽略——死的权限规则、不存在的规则命名空间、可能无效的跨目录树 deny、`excludedCommands`、假的环境变量。SDK 的 schema 是宽松的（多写、写错字段都不报错）。

**对"写进去不报错"的配置，必须双重确认**：(a) 一个不调 SDK、只打印最终 options 的离线复现脚本；(b) 一条断言**磁盘上的真实结果**的 live probe。只测 options 形状的单测毫无保护作用。"悄悄发出但被忽略的配置，比没有配置更糟。"

---

## 4. Agent containment：威胁模型与纵深防线

### 4.1 威胁模型：防蠢不防坏

对手不是恶意 agent，而是无人值守下偏离剧本的模型行为。多处设计明确以"agent 没有作恶动机"为前提。要防的事：

1. **越界写**：相对路径天然落在 cwd；越界靠的是绝对路径、`cd`、`git -C <path>`、Write / Edit 工具的绝对 `file_path`。
2. **污染用户主仓库**：留下未跟踪文件（让后续的写回步骤看到不干净的工作区而放弃）；或直接在主干上提交（导致任务分支与主干分叉，快进合并失败）。
3. **路径发现**：agent 得知主仓库的真实路径（见 4.3）。
4. **无人值守挂死**（见 2.8）。
5. **宿主破坏 / 泄密**：读不限制 + 出网不限制即可成立。
6. **静默失效的配置**（见 3.8）。

### 4.2 防线快照，以及哪些真正承重

```
L1  SDK 规则层    dontAsk + allowedTools + 4 条 git worktree deny + canUseTool 兜底
L2  OS Seatbelt   profile 原样透传 + 系统注入 denyWrite: [主仓库路径, realpath]
L3  worktree 边界 所有任务（含扫描）的 cwd 都在数据目录下的独立 worktree，不在用户主仓库
L4  信息最小化    给 agent 的上下文里不含主仓库路径；三份 prompt 都有"工作环境"前言
L5  系统事后纠正  扫描：写回 → 发现工作区不干净 → 尝试回收越界文件 → 重试
                 实现：记录开工时目标分支的位置，合并前发现异常提交就重置
```

**真正承重的是 L3 + L5。** L1 的作用是降低 L5 的触发率；L2 对主仓库的保护按项目自己的结论并不承重（3.7）；L4 只降低概率。

### 4.3 路径发现的向量

Agent 得知主仓库路径的来源，按被发现的顺序：
1. 系统自己在初始化数据里给的 `project.path`——"我们无意中**邀请**了绝对路径越界"；
2. 扫描 prompt 里 "produce AGENTS.md at its root" 的歧义："its root" 指 cwd 还是刚得知的那个路径？模型选了后者。**在当时给它的信息下，越界是合理行为**；
3. `git worktree list`——linked worktree 与主仓库共享 `.git` 管理目录，git 的自省命令必然暴露主 worktree 的路径。

未堵的同类向量：`git rev-parse --git-common-dir`；直接读 worktree 里的 `.git` 文件（内容就是 `gitdir: <主仓库>/.git/worktrees/<id>`）；解释器包装的 `git worktree list`。再加 deny（比如 `Read(./.git/**)`）会误伤正常的 git 操作，所以 deny 列表刻意保持最小，靠 L5 接住漏网的。

### 4.4 信息最小化，以及 prompt 的极限

做法：
- 初始化数据里去掉主仓库路径，只留 id、名称、主干分支名和一段**项目概览文本**。概览原本是子进程自己去读主仓库的 `AGENTS.md`；改成**系统侧预读**、把内容作为字符串传过去。不变量：以后需要任何项目元数据，一律系统侧取好再内联，**不要把路径加回去**。
- 三份 prompt 顶部都加"工作环境——先读这段"：cwd **就是**项目根，别去找"真正的"项目；只用相对路径；不要 `cd`，不要 `-C <path>` 之类的工作目录覆盖；"cwd 之外的写入会被 OS sandbox 拦截，尝试只会浪费一轮"。最后这句按项目自己对 sandbox 的理解是**夸大的**（`generic` 下 cwd 外几乎都能写），属于威慑性措辞。

**极限【实测】**：同一套 prompt，第 2 次 live smoke 的扫描干净通过，第 4 次失败，两次之间的改动都不针对"遵守 prompt"。结论：**prompt 能降低越界率但消不掉，绝不能当唯一防线。**

连带的坑：注入到 prompt 里的 `AGENTS.md`、Issue 描述、旧 spec、Reject 反馈可能含字面的 `{{...}}`。"未解析占位符"的校验必须只在**模板渲染**那一步做，不能对注入后的全文做，否则用户的文本会被当成模板语法报错。

### 4.5 扫描工作流：独立 worktree + 系统写回 + 越界回收

**问题**：扫描需要把 `AGENTS.md` / `CLAUDE.md` / `kb/` 写进用户仓库，但不能让 agent 碰别的。

**试过和否决的方案**：

| 方案 | 结局 |
|---|---|
| 直接在用户主仓库里跑，靠 `allowWrite` 收窄到两个路径 | `allowWrite` 不收窄 → agent 对整个主仓库有写权限 → 事故 |
| `denyWrite: [仓库根]` + `allowWrite: [那两个路径]` | 被 `TC-2D-LIVE-002` 证伪（deny 是最终裁决） |
| 规则层 `Edit(...)` | Bash 写入规则层拦不住 |
| 用 `canUseTool` 逐次审查每个工具调用 | 每次调用多一次 IPC 往返，以延迟为由否决（后来只用它做兜底 deny） |
| 影子副本 + `git stash / apply` 回放差异 | 仅保留为 Seatbelt 不可用时的保险，未做 |
| **独立 worktree + 系统侧写回** | **采纳**：不依赖 sandbox 能否收窄；agent 在扫描 worktree 里乱写乱提交，只影响一个一次性分支 |

**写回机制**的要点：
1. 用户工作区必须干净（`git status --porcelain` 为空）、且 HEAD 必须在主干上，否则**放弃写回**——永远不静默动用户未提交的工作。代价：长期不干净的仓库永远拿不到新的 `AGENTS.md`。
2. 只拷三个固定目标。拷贝时保持 symlink 形态（`dereference: false`），否则 `CLAUDE.md → AGENTS.md` 会被拷成普通文件。
3. `git add` **只 add 实际拷过去的路径**——写死三个路径的话，pathspec 不匹配会报错。
4. 暂存区无差异 → 不产生空提交（幂等重扫）。
5. `git commit -m 'vibench: scan update' --no-verify`。`--no-verify` 是刻意的：系统提交不应该被用户的 pre-commit hook（类型检查、GPG 交互）卡住。作者沿用用户的 git 身份；message 前缀就是审计信号。

**越界回收**：写回因"工作区不干净"而放弃时，如果 `git status --porcelain` 的**每一行**都匹配 `^\?\? (AGENTS\.md|CLAUDE\.md|kb\/.*)$`（只有未跟踪的、且只是这三个路径），就认定是 agent 写错了位置：把它们搬回扫描 worktree、清理主仓库、重试写回。任何已修改、已暂存、已删除或别的未跟踪文件 → 拒绝回收，**不碰主仓库**。原则："不理解的脏形状绝不救；保住用户的工作，比偶尔误拒重要。"

回收机制的边角问题【静态核实】：用户自己本来就有未跟踪的 `kb/` 草稿时，它与 agent 的越界文件无法区分，会被"救"走并随写回**替用户提交**；只能救未跟踪的文件——agent 如果改了已跟踪文件或在主仓库提交了，扫描阶段没有对应的纠正手段。

**一条 schema 教训**：扫描任务不属于任何 Issue，最初靠"任务的 worktree 路径 == 项目路径"来反查项目。改成独立 worktree 后这个等式不成立，只能给任务表加一列 `project_id`。考虑过用分支名模糊匹配，但排队阶段分支名还是空的。

### 4.6 实现阶段的"开工快照 + 合并前重置"——以及它的严重缺陷

**机制**：实现阶段启动时，记录目标分支当时的 HEAD。合并前，如果目标分支的 HEAD 变了，取出中间所有提交的 subject；只要有一条**不以 `vibench:` 开头**，就 `git reset --hard` 回记录的位置，发一条 warn 级告警，然后继续变基与合并。全是 `vibench:` 前缀（例如期间完成的一次扫描写回）则不重置。

设计意图是自愈："agent 只应该通过自己的分支提交，直接提交到目标分支的东西丢掉是期望的结果。"

**缺陷【静态核实】**：`vibench:` 前缀判别的是"系统自己的提交 vs 其它一切"，而"其它一切"远不止 agent 的越界提交：

1. **同项目的并行任务互相覆盖。** 任务 A、B 都已进入实现阶段（B 的快照早于 A 的合并）。A 先合并，目标分支前进，多出来的是 A 的 agent 写的提交——subject 当然不带 `vibench:`。B 合并时，这些提交被判定为异常，目标分支被重置回 B 的快照位置，**A 的成果从目标分支上消失**，然后 B 变基、快进合并。A 的任务记录是 `done`，它的提交只能从 A 的任务分支（从不删除）或 reflog 里找回。合并测试自己的注释也印证了这一点：为了测变基，它特意让目标分支"用一个 `vibench:` 前缀的提交前进，这样重置才不会触发"。
2. **误伤用户。** 用户在任务实现期间自己往目标分支上提交，合并时同样被静默抹掉，只留一条琥珀告警。
3. `reset --hard` 还会连带丢弃主仓库工作区里对已跟踪文件的未提交修改；合并逻辑里没有写回机制那样的"工作区必须干净"前置检查。
4. 反方向：前缀不是密码学的，agent 写一个 `vibench: xxx` 的提交就能绕过（接受理由：判别符不出现在给 agent 的任何信息里）。
5. **未覆盖的窗口**：方案阶段 agent 直接提交到目标分支的内容，会被实现阶段的快照"吸收"为基线，之后不会被清除。

**改进方向【建议】**：
- 不要用 commit subject 判别。让系统记住"每个（项目, 分支）上一次由系统自己写入后的 HEAD"（每次扫描写回、每次合并后更新），合并前只拿它和当前 HEAD 比：相等 → 正常；不等 → 中间的提交来源不明。
- 来源不明时**不要自动 `reset --hard`**，而是让合并失败并把情况呈现给用户。自动销毁数据的"自愈"只有在判别绝对可靠时才可接受。
- 更根本的：如果 agent 从物理上写不到主仓库（见 4.7），就根本不需要这层检测。

**顺序约束【实测】**：如果保留这套机制，检测必须在变基**之前**。先变基的话，越界提交会被折进任务分支，之后无法通过正常的合并逻辑剥离。

### 4.7 更强隔离的方向

- **用 `git clone --local`（或 `--shared`）代替 `git worktree add`**【建议】：clone 有独立的 `.git`，`git worktree list` 这个自省向量直接消失，agent 也改不到主仓库的 refs / hooks / config。代价：合并要从"同仓库快进"变成系统侧 `git fetch <clone> <branch>` 再快进；`--local` 硬链接对象的磁盘与 GC 语义要处理；`origin` remote 会记录主仓库路径，clone 后要 `git remote remove origin`。它不依赖任何 SDK 行为，性价比可能高于"把 worktree 迁出 home"。
- worktree 迁出 home + deny 整个 home（3.3）。
- 容器、独立 uid、chroot。
- 对 `.git/hooks`、`.git/config`、`.git/info/exclude` 做内容哈希审计（见 14.4）——**`.git/hooks` 是真正的提权路径**：hook 会在合并时以系统服务的权限执行。

---

## 5. Git 工作流

### 5.1 worktree 与分支的生命周期

- 创建：`git -C <主仓库> worktree add -b <任务分支> <数据目录>/worktrees/<项目id>/<任务id>/ <目标分支>`。
- 分支命名：`vibench/i<Issue id 前 6 位>-<标题 slug ≤40>-t<版本>`；扫描任务：`vibench/scan-<项目 id 前 6 位>-t<版本>`。`vibench/` 前缀便于批量识别清理；短 id 让分支在 slug 漂移时仍能锚定 Issue；`-t<版本>` 让重试序列在 `git branch -a` 里一目了然。因为每个任务分支都是新分支，不会撞上"同一分支不能被两个 worktree 同时检出"的 git 限制。
- **跨关口复用**：同一个任务的实现阶段复用方案阶段的 worktree 和分支。worktree 只是文件系统位置，重建会撞 "branch already exists"【实测：第一次 live smoke 就踩到】。
- **Reject / Retry 新建**：新任务 = 新 id + 新版本号，路径和分支名自然不冲突。
- 移除：先 `git worktree remove [--force]`，失败退回 `rm -rf`（worktree 可能已与仓库脱钩）。
- **全代码库没有任何 `git branch -d`**【静态核实】：任务分支永不清理。连带问题：扫描任务的版本号恒为 1 → 分支名恒定 → 同一项目**第二次扫描会在 `worktree add -b` 处因分支已存在而失败**。
- 只有合并成功和扫描成功会清理 worktree；失败 / 取消 / 被拒任务的 worktree 永久保留。"列出过期 worktree"的接口和归档目录都已就位，但定时回收从第一天延期到停工。

### 5.2 合并流程：检测 → 变基 → 快进，顺序是承重的

1. 状态先转"合并中"。
2. 解析目标分支（Issue 的 base branch；无 Issue 时回落到项目主干）。Issue 由合并函数**内部自读**，而不是作为参数传入——这从根上消除了"某个调用点忘了传、导致变基到错误分支"的风险。
3. 主仓库的 HEAD 必须正停在目标分支上（`git symbolic-ref --short HEAD`；detached HEAD 会抛错，同样归为失败）。
4. 越界检测与重置（4.6）。
5. 在 worktree 内 `git rebase <目标分支>`；冲突 → best-effort `git rebase --abort` → 失败（变基冲突）。
6. 在主仓库内 `git merge --ff-only <任务分支>`；失败 → 失败（合并冲突）。
7. 成功 → `git rev-parse <目标分支>` 取合并后的 SHA → 任务完成 → 清理 worktree。

**优雅降级**：第 4 步里 `git log` 失败（浅克隆、缺对象）时当作"没有异常提交"→ 不重置，让后面的变基和快进自己暴露真实状态。不要把它收紧成"必须成功"的硬门。

**单一出口**：手动合并和"审批即自动合并"走同一个函数，所有合并后的副作用（比如"合并到了非主干"的事件）只有一个出口。

### 5.3 快进合并发生在用户的主工作区：一个没被设计覆盖的限制

`git merge --ff-only` 是在用户的主仓库目录里执行的，只能快进**当前检出的分支**。后果：要合并一个目标分支是 `release/1.0` 的任务，用户必须先手动在自己的项目目录里 `git checkout release/1.0`，否则合并以"分支不对"失败——而且失败原因被归类成了"合并冲突"，界面没有任何提示。"主干与发布分支并行推进"在合并这一环并不真正并行。

**改进方向【建议】**：不依赖检出去推进一个未检出的分支——`git fetch . <任务分支>:<目标分支>`（对未检出分支做仅快进更新）；或 `git update-ref` 配合祖先检查；或在一个临时 worktree 里检出目标分支再合并。更彻底的是重新回答"系统应不应该触碰用户正在使用的工作目录"（见 PRD 9.7）。

### 5.4 分支枚举与只存在于远端的分支

- 用两次 `git for-each-ref --format=%(refname)` 分别取 `refs/heads/` 与 `refs/remotes/origin/`，后者去掉 `origin/` 前缀并对本地去重。选 `for-each-ref` 而不是 `git branch -a`：无分页、无颜色码，适合解析。
- **必须过滤 `refs/remotes/origin/HEAD`**：clone 出来的仓库里它是个 symbolic ref，不过滤会冒出一个幽灵分支 `HEAD`。
- 为什么要包含远端：发布分支经常只存在于远端（刚 fetch 之后），不包含的话 hotfix 流程在新 clone 的仓库上会静默漏掉合法的目标分支。
- **同一个函数**同时服务于：界面下拉选项、创建 / 修改 Issue 时的校验、任务启动时的存在性判断——保证"下拉给的就是服务端接受的"。
- 任务启动时：用完整的 `refs/heads/<name>` 做 `rev-parse --verify` 区分"本地有"和"只有远端"（用完整前缀避免误匹配 tag）；只有远端则先 `git branch <name> origin/<name>` 建本地跟踪分支。**必须先建本地分支**：否则 `worktree add -b <new> <path> <base>` 会把 `<base>` 解析到 remote-tracking ref，破坏下游"目标分支是本地分支"的不变量。副作用：这是对用户仓库的写操作。
- "目标分支不存在"的判定要放在泛化的"启动失败 → 崩溃"那个 try/catch **之前**抛出，否则精确的失败原因会被覆盖成"崩溃"。
- 系统全程**不执行** `git fetch / pull / push`【静态核实】。远端分支列表完全依赖用户自己 fetch 过的 remote-tracking refs。

### 5.5 零碎但会咬人的 git 细节

- **`git rebase --abort` 在没有进行中的 rebase 时以非零退出**（128）。任何调用点都不能把它当致命错误。需要在多个 git 版本上验证。
- 主干分支探测顺序：`git symbolic-ref refs/remotes/origin/HEAD` → `git rev-parse --abbrev-ref HEAD` → 兜底 `'main'`。
- 冲突后立即 abort 的意义：让 worktree 回到 rebase 之前的 tip、保持干净，给下一次恢复尝试（人工或 agent）一个确定的起点。
- "实现必须至少有一个提交"的检查，对比的是**项目主干**..HEAD，而不是 Issue 的目标分支【静态核实】——对非主干目标分支的 Issue，判定可能误放行。这是引入"目标分支"概念时的遗漏。
- 服务重启时不会清理停在 rebase 中途的 worktree。rebase 是同步执行、耗时很短，窗口极小但存在。

---

## 6. 每任务一个子进程的运行时

### 6.1 进程树，以及为什么每个关口都是全新进程

进程树：后台服务 → `child_process.fork(任务运行器)` → SDK 再 spawn 原生 `claude` 二进制。（强杀任务运行器之后孙进程是否被可靠回收，未验证。）

每个关口（方案 / 实现 / 扫描）都是一次独立的 fork + 全新的 `query()`，**从不 resume 会话**。实现阶段拿到的是磁盘上 spec 文件的全文，而不是方案阶段的对话。理由：人工审批可能隔很久，不应该保活进程或会话；服务重启不丢上下文；spec 被迫自足、可审计；被 Reject 之后天然是全新尝试；不绑定某个 agent 厂商的会话机制。子进程隔离的附带收益：崩溃隔离、可以用信号取消、每个任务独立的 cwd 和 sandbox、输出可以按任务落盘。

### 6.2 IPC 合约

- 用 Node 内置的 fork IPC，消息用 Zod 判别联合定义。子进程 → 服务：就绪、提交方案、提交实现、证据、自评、进度、改标题、agent 事件、致命错误、结束扫描。服务 → 子进程：初始化数据、回执、关闭。
- **带关联 id 的消息等待回执**（超时 30 秒）。提交类消息在回执失败时让工具抛错，agent 看得到并重试。只有必须"等服务持久化完成才能把控制权还给 agent"的消息需要回执。
- **agent 事件只传投影**：init（会话 id、插件、slash commands）、工具调用（名称、id、来源）、工具结果（id、是否出错）、用量。模型输出的文本转成一条来源标为"模型输出"的进度消息；"完成"不发消息，以进程退出表示。
- 规则：runner 的事件类型是 IPC 的**上限**——新事件类型先进 runner 包再向下传，禁止临时加 IPC 消息种类。
- 畸形消息：记日志；有 id 则回失败回执；不写库、不崩溃。
- **别把两个 "init" 搞混**：任务运行器等的是服务 IPC 的首条消息；SDK 自己的 init（以及先于它的 hook 消息）走 runner 内部，不碰 IPC。

### 6.3 按子进程串行化的 DB 写

**竞态**：`submit_spec` 与子进程 `exit`（或 SIGTERM）可能落在同一拍。退出处理如果先于 DB 写完成而执行，会把一个实际已经提交的任务判成"未提交就结束"或"服务停止"。
**解法**：为每个子进程维护一条 promise 链，把该子进程 IPC 消息触发的 DB 写串起来；退出处理先 `await` 链尾再做对账。
**结论**：不是可选项。没有它，关机竞态测试必然 flaky。以后任何由 IPC 触发写库的新消息都要进这条链；取消处理在发信号之前也要等链尾。

### 6.4 退出对账与取消标记

退出时：已经见到提交 → 状态已对，不动；状态已是"已取消" → 保留；否则退出码非零 → 崩溃，退出码为零但没有提交 → "未完成"，被 SIGTERM → "服务停止"。致命错误消息即刻判崩溃。每条消息都刷新"最近活动时间"（后来成为停滞检测的依据）。

**坑**：取消也是发 SIGTERM，原来的对账逻辑会把它写成"服务停止"，对取消是错的。解法：一个"正在被用户取消"的任务 id 集合，取消时置位，退出处理检查后写"已取消"并清除。

**缺陷【静态核实】**："保持不动"的名单里没有"已被拒"：通过 API 直接 Reject 一个运行中的任务不会杀子进程，子进程退出后状态会被改写成"未完成"（界面不暴露这个入口，但 API 允许）。

### 6.5 取消链与"未 fork 的任务"

取消一个活进程：发关闭消息 → 等 2 秒 → SIGTERM → 等 1 秒 → SIGKILL；子进程侧用 AbortController 中止 run。

**`spawner.cancel` 对它不认识的任务 id 是 no-op**——还在排队、尚未 fork 的任务它根本不知道。所以任何"取消"逻辑都要两条臂：有活进程 → 走取消链；没有 → 直接改库（这是"状态写必须经统一入口"规则的白名单例外之一）。级联取消（比如 Reject 实现时取消它的附属任务）尤其容易漏掉排队中的那一条臂。

### 6.6 fork 与 TypeScript loader

**现象【实测】**：子进程启动后立刻以 0 退出，任务被判"未完成"。
**原因**：fork 目标解析到了不存在的 `.js` 文件，且 fork 没有透传 `process.execArgv`，子进程没有 tsx loader，加载不了 `.ts`。
**修复**：优先 `.ts`（开发态）、回退 `.js`（构建产物），并透传 `execArgv`。vitest worker 的 `execArgv` 不含 tsx，live 测试仍需自己注入 `--import tsx/esm`。
**教训**：所有单测都注入了自己的 fork 目标，把这个 bug 完全掩盖了。开发态（tsx）与生产态（构建后的 `.js`）的 fork 路径靠隐式约定，容易被无意破坏。
fork 目标用 `import.meta.url === file://<argv[1]>`（加 `fileURLToPath` 兜底）判断自己是否作为入口运行，保证同一模块在两种形态下都能当入口。

### 6.7 SDK 不写 stdout：日志管道是空的

SDK 完全走自己的管道通信，任务运行器的 stdout / stderr **几乎是空的**，于是"实时日志"这条管道在正常路径下从不触发【实测】。做法：任务运行器主动向 stderr 打启动 / 退出 banner，SDK 错误也总是落 stderr（结构化的致命错误 IPC 可能在进程退出时丢失）。另有一个调试开关把每个事件打到 stderr。

**产品层面的后果**：日志文件里几乎没有 agent 的行为内容；而 agent 的行为（进度、模型输出、工具调用）只作为实时事件广播、**不落库**。合起来就是：任务的过程无法回放。这是宏观层功能（巡检、站会）的首要前置缺口。

### 6.8 启动对账与优雅停机

- 启动对账必须在 HTTP **开始服务之前**执行——这样新请求即使立刻 spawn 也不会与对账竞争。调度器的并发计数每轮查库、不维护内存计数器，所以重启后天然正确。
- **缺陷【静态核实】**：对账的状态集合里**没有 `running:scan`**。服务被强杀后，扫描中的任务会永久残留——占并发名额、让 Re-scan 一直报"扫描进行中"；对它取消也无效（没有活进程时，对运行中状态的取消是 no-op）。
- 停机顺序：停调度器 → 关 WS → 通知所有子进程退出（5 秒宽限 → SIGTERM → 2 秒 → SIGKILL）→ 关 HTTP → 关 DB。调度器必须先于子进程池停止。

---

## 7. 状态机与事件纪律

### 7.1 单一的状态转换入口

所有由 agent 消息引起的状态变化都经过一个"近乎纯"的转换函数：校验前置条件 → 单事务写库 → 返回回执与状态变化 → 发布语义事件。集中于此的理由：前置校验和状态变更事件不会漏；可以脱离子进程做单元测试。

白名单例外（状态写发生在入口之外）：调度器插入排队任务；方案审批通过后翻到实现阶段；合并过程；没有活进程时的取消；启动对账。除此之外一律禁止在路由里直接 `UPDATE` 状态。

### 7.2 已知的事件缺失【静态核实】

- 子进程退出对账（崩溃 / 未完成 / 服务停止）和启动前置失败**只写库、不发状态变更事件**——界面要等下次拉取才知道任务失败了。
- agent 改标题、首次写入 spec 路径时不发 Issue 更新事件。
- 方案审批会多发一条重复的状态变更事件。

### 7.3 事件总线与广播

进程内的带类型 pub/sub，无 topic；监听器抛错被逐个捕获，不拖垮总线。WS 层订阅总线，把每个领域事件原样 JSON 广播。**禁止直接操作 WS 客户端集合**——发事件，让广播层去扇出。30 秒的心跳只表示存活，不与任务语义混用。广播无订阅过滤，所有客户端收全量（本机场景不成问题；"按项目 / 任务订阅"从第一天延期到停工）。

### 7.4 "由状态变化触发新任务"该挂在哪

想在"实现已提交"时自动起一个附属任务（如 Proof of Work），直觉是写进状态转换函数。**不行**：转换函数的依赖里刻意不含 spawner，而 spawner import 了转换函数——塞进去就是循环依赖。正确的位置是 spawner 处理完一条消息之后（那里已经在检查"这次转换的结果是什么"）。而且只应该**插入一条排队记录**交给调度器，不要直接 fork，否则会短暂突破并发预算。

---

## 8. 调度器

- **单飞 tick**：上一轮没结束时新的一轮直接丢弃，不排队。tick 函数公开，供测试和路由同步调用。
- 资格判定、排序、时间窗口是纯函数；时间窗口在 JS 里算（SQL 写跨午夜逻辑很别扭），按服务所在机器的**本地时区**取小时，区间 `[start, end)`，`start > end` 表示跨午夜。
- **两处比较器必须一致**：SQL 的 `ORDER BY`（`COALESCE(sort_rank, 9223372036854775807)` 实现 NULLS LAST）与 JS 比较器（`Number.MAX_SAFE_INTEGER`）。有一条测试的期望值因为排序规则变更被**有意翻转**过——如果有人"修回去"，调度顺序和拖拽持久化会悄悄不一致。
- Reject 路由**不同步 spawn**，只写一条排队记录——避免两个 HTTP 请求竞争 spawn，统一走调度。
- **候选查询的缺陷【静态核实】**：候选条件是"Issue 为 backlog 且没有阻塞态的任务"，而阻塞态集合不含任何终态。于是：(1) 任务 `done` 之后 Issue 仍是 backlog（系统从不把 Issue 置为 done）→ **已合并的 Issue 会被再次调度**；(2) 任务失败或被取消后 → 下一轮自动新开一版 = 隐式无限重试。唯一的刹车是"方案提交前连续崩溃 3 次"（且用户显式排队的重试不受此限）。修复需要先回答产品问题（PRD 9.3、9.4）。
- **未兜底的 rejection【静态核实】**：调度器里 spawn 的 promise 被 `void` 掉了；目标分支缺失或 worktree 创建失败时 spawn 会 throw，而进程里没有 `unhandledRejection` 处理——可能导致服务崩溃。
- **设置没有接全【静态核实】**：全局默认模型只覆盖方案阶段和导入 / 重扫触发的扫描；**实现阶段和扫描重试**走的是路由里自己的缺省值（环境变量 → 硬编码）。Issue 级的模型覆盖字段只存不读。
- 并发上限只约束"新开方案阶段"；扫描和"审批后启动实现"都是立即 spawn，不检查上限。

---

## 9. Prompt 组装

- 模板是纯 `.md` 文件，`{{key}}` 字面替换，缺 key 直接抛错，防止带着未解析的占位符上线。校验只在模板层做（见 4.4）。
- **工具按阶段在工厂层过滤**：runner 用"传进来的工具集的 key"生成 `allowedTools`，所以只要只构造当期的工具，"注册"与"白名单"就同步收窄，不会出现"白名单里有、但没注册"的错位。
- **实现阶段的 prompt 不含 Issue 描述和项目概览**【静态核实】——只有标题和 spec 全文。这是"spec 即记忆"的硬核版本，也意味着 spec 里漏写的背景，实现 agent 无从得知。
- **spec 路径的坑【静态核实】**：spec 路径由**当前标题**的 slug 推导，而 Issue 上记录的 spec 路径"首次写入后不再覆盖"。两次尝试之间标题变了（agent 改名或用户编辑），v2 的 agent 会写到新路径，而 Issue 仍指向旧路径 → 审批时报"spec 文件缺失"。
- 读取 spec 内容时，优先读最新任务的 worktree，回退到主仓库（合并之后文件才落在那里）。**证据文件的读取没有这个回退**，只按主仓库路径解析 → 合并之前证据文件读不到。
- 当前的 prompt 是最小版本，只在"建一个 hello.txt"级别的任务上验证过。设计文档里的 spec 结构、自评结构、证据要求都还没写进 prompt；没有规定 commit message 格式；没有要求写工作日志。值得加的一句："不 `git commit` 就不算数。"
- 几个被丢弃的 agent 输出【静态核实】：自评的 markdown 正文没有落库（只存了一条占位记录）；"提交实现"的摘要、分支、PR 链接三个参数都没有被持久化或校验；"结束扫描"的两个参数没有被使用。

---

## 10. 数据层

- SQLite（better-sqlite3，WAL，外键开启）+ Drizzle。**没有迁移框架**：启动时跑一份幂等的 DDL；加列用 `PRAGMA table_info` 探测后 `ALTER TABLE`，单进程写库，不需要 try/catch。
- **SQLite `ALTER TABLE` 的几个约束**：`NOT NULL` 的 `ADD COLUMN` 必须带默认值——所以先落一个空值默认，再用带条件的 `UPDATE` 回填，回填条件本身保证重跑幂等；`ADD COLUMN` 拒绝大多数 CHECK 形式——枚举一律在 Zod 层校验；`RENAME COLUMN` 需要 SQLite ≥ 3.25，做成三态幂等（新库已是新名 / 两个名都没有 → 加新名 / 只有旧名 → 重命名）。
- 回填排序值时用了**过程式代码**（事务内，`WHERE … IS NULL` 保幂等）而不是 `ROW_NUMBER() OVER`，顾虑是旧的 SQLite 构建不支持窗口函数。
- 下游对"迁移中途的空值"做防御：目标分支为空串时回落到项目主干，防止手工造的行让 spawn 崩掉。
- **`json_each` 展开 JSON 数组列**：`SELECT DISTINCT value FROM issues, json_each(issues.tags) WHERE … ORDER BY value` 一条 SQL 完成"项目内用过的全部 tag"，无 N+1。
- **互斥靠同步事务**：check-then-insert 之所以可靠，依赖三件事同时成立——SQLite 单写者、better-sqlite3 同步 API、服务单进程。一旦有人用 async 包装 DB，这个保证就变弱。更稳的做法是 **UNIQUE partial index**，把"每个父任务最多一个活跃子任务"这类不变量交给数据库强制。
- "项目已存在"（409）靠**匹配 UNIQUE 约束错误的消息文本**来翻译——改列名或放宽唯一性会让它静默失效。
- 行 → 对象的映射函数在 **4–5 个文件里各有一份**。对策：新字段声明为必填的 `T | null` 而不是可选 `?:`，这样漏改任何一份都编译失败，用类型穷尽性当安全网。去重一直被推迟。
- 设置文件首次读取时会把默认值写盘——"第一次读取带副作用"，测试夹具要注意。JSON 损坏或 schema 不符时服务直接启动失败，没有恢复界面。

---

## 11. 界面的实时架构

### 11.1 WS 事件触发"重读"，而不是直接改缓存

HTTP 始终是真相源；WS 事件只是"该重读了"的信号（让对应的查询失效并重新拉取），省去把事件 payload 手工同步进缓存的复杂度。localhost 上这点延迟"可感知但不烦人"。除拖拽外一律不做乐观更新——正确性优先于即时性。

**例外是高频事件**：日志块和进度事件只追加到按任务分桶的内存 buffer，**绝不触发失效**，否则会变成 refetch 风暴。mutation 成功回调与随后到达的 WS 事件会各失效一次——设计上视为幂等。

**over-invalidation 的教训**：第一版的失效映射不只是"不全"，而是"错的"——Issue 相关事件会失效审阅队列（后者按任务状态取数，与 Issue 无关），而"扫描完成"事件反而漏了任务列表。修正时的规则是"扩展**并且**收紧"，并在同一改动里更新断言旧行为的测试。

### 11.2 纯函数 + 穷尽 switch

WS 分发是一个纯函数 `handleWsEvent(queryClient, event, deps)`，连接工厂把每条消息委托给它；测试直接调用它，生产与测试同一路径。switch 末尾 `default: assertNever(event)`——新增领域事件类型而不加分支会在类型检查阶段失败。注意这个穷尽是按**事件种类**的，新增任务**状态值**在这一层是静默可加的。

### 11.3 从 React 树外触发界面

WS 分发器活在 React 之外，无法直接挂载对话框。解法链：事件 → 全局 toast API（React 外可用）→ toast 的动作回调写入一个 zustand store → 挂在应用根部的宿主组件订阅 store 并渲染对话框。把"显示提示"做成可注入依赖，测试就能不挂 toast 直接断言预填内容。状态库的约定：每个关注点一个小 store，不做大一统。

### 11.4 拖拽排序

- **jsdom 里测不了 dnd-kit 的传感器**（没有可用的 `PointerEvent` / `getBoundingClientRect`）。做法：把放下后的处理导出成纯函数，测试用合成的拖拽结束事件直接调用；键盘可达性降级为手工清单。
- 手柄模式：节点 ref 挂卡片容器，**激活器 ref**（加监听器）挂手柄按钮，这样卡片其余区域的点击才能落到 onClick；指针传感器设 4px 激活阈值。
- 服务端单事务重写排序值、只发**一条**"已重排"事件——N 条"Issue 已更新"会冲垮总线，并迫使前端逐卡重算。
- **两个缺陷的根因【静态核实】**：(1) 乐观更新只重排了缓存数组，没改各 Issue 的排序值，而渲染层按排序值重排 → 乐观更新基本不可见；(2) 前端提交的是"Backlog **列**里的卡片"，服务端校验的是"**状态**为 backlog 的全部 Issue"——后者还包含显示在其它列的那些（它们的状态同样是 backlog）→ 只要项目里有在跑或待审的 Issue，拖拽就 409。
- 这两个缺陷之所以没暴露，是因为**整个界面从未在真实浏览器里跑过冒烟**（见 15）。

### 11.5 表单与组件的小坑

- **`datetime-local` 的时区坑**：`toISOString().slice(0, 16)` 输出的是 UTC，而 `new Date('YYYY-MM-DDTHH:MM')` 按本地时区解析；提交时补 `:00Z` 才能保证往返稳定。代价是界面实际以 UTC 显示和解析，却没有任何时区标注。
- Radix 的 `AlertDialogAction` 默认点击即关闭；要"成功才关、失败保持打开"，需要对它 `preventDefault`，由 mutation 结果驱动关闭。
- 选了原生 `<select>` 而不是 Radix Select：测试脚手架用 `fireEvent.change` + `getByRole('combobox')`，Radix 的 popover / portal 不配合。需要搜索 / typeahead 时再换。Radix Switch 依赖 `ResizeObserver`，jsdom 没有，要在测试 setup 里 shim。
- `vi.mock('@/lib/api')` 用对象字面量穷举全部 hook——任何新增 hook 都会打破无关的测试文件。应改为"展开原模块 + 局部覆盖"。
- 宽松的 PATCH schema：不可改的字段靠"不出现在 schema 里"被静默剥离，而不是用严格模式拒绝。
- "是否需要重启"在路由 handler 里比较新旧值计算，设置管理器保持纯持久化。

---

## 12. 开发环境与运行形态

- **界面挂载方式由 `NODE_ENV` 决定**：生产 → 服务直接托管构建好的静态产物；测试 → 不挂载；其余 → 反向代理到 Vite 开发服务器。三者互斥，由入口决定，服务端代码不再自己猜产物路径。SPA fallback 不得遮蔽 API 路由（API 统一放在命名空间之下）。
- **开发态的 HMR**：服务除了代理普通 HTTP，还要把 Vite 的 HMR WebSocket 升级请求（固定路径）转发过去——用零依赖的原始 TCP socket 管道实现；WS 层为此提供了一个"未知升级路径"的钩子，默认行为仍是销毁 socket。
- **IPv4 钉死是承重的**：Vite 必须监听 `127.0.0.1`。Node 20+ 会把 `localhost` 优先解析到 `::1`，而一个只监听 IPv6 的 Vite，对服务的 `http.request({ hostname: '127.0.0.1' })` 代理是不可达的。
- 用 `portless` 提供单一的 `https://…localhost` 入口（首次需要 sudo 安装本地 CA 并绑定 443）；一个纯 `child_process` 的编排脚本同时拉起服务和 Vite、给输出加彩色前缀、转发信号——这样不必引入 `concurrently`。
- **WS 连接建立时的问候消息不能在 `connection` 回调里同步发**：测试客户端此时还没挂上 message 监听，会丢。延迟约 20ms 发送。动 WS 代码时必须保留。
- 选型备忘：Hono（`@hono/node-server` 包的是原生 `http.Server`，WS upgrade 钩子本来就需要它；代价是拿底层 server 要一处强转）；原生 `ws` 挂在共享 server 的 `upgrade` 事件上，而不是用框架的 WS 适配器；涉及真实 socket 的测试用 vitest 的 `forks` 池。
- 开机自启（launchd LaunchAgent）与安装器一直没做。

---

## 13. 安全边界备忘

- **无鉴权，信任边界 = 只监听 loopback。** 监听地址可以显式改成 `0.0.0.0`，那等于把整个 API（含本机目录浏览和任务控制）无认证地暴露给局域网。
- **目录浏览接口没有访问边界**：设置里的"可浏览根目录"只是界面书签，接口能列出服务进程可读的任意目录。
- **localhost 的 CSRF 缺口【推断】**：浏览器允许对 localhost 发跨源的 simple request 而不走 preflight，所以用户浏览器里的恶意页面可以向本机服务发 POST——审批、Reject、取消都暴露。修法：加 `Origin` / `Sec-Fetch-Site` 校验中间件。未做。
- 证据文件接口的防穿越：`path.resolve` 后检查前缀；拒绝绝对路径；证据不属于该任务时返回 404。
- 如果将来要做手机 / 外网接入，参考 paseo.sh 的做法：可自建的端到端加密 relay + 扫码配对，明显优于开放 LAN 绑定。

---

## 14. 两份未实现设计里的技术要点

### 14.1 Proof of Work：为什么是独立任务，而不是实现阶段里的"第二次模型调用"

后者工作量只有三分之一。否决理由都是运营上有意义的能力：无法只重试取证而不重跑实现；成本混在一起；沿用实现阶段的 sandbox，取证 agent 可以提交代码且无从审计；实现被 Reject 后无法再提供证据；实现全程在改 worktree，"开工时的 HEAD"无定义，审计无处安放。触发点与调度方式见 7.4；幂等性用 UNIQUE partial index 保证（见 10）。

### 14.2 截图：系统侧的浏览器 + IPC 往返

- agent 永不自己起浏览器。截图工具的 handler 跑在 agent 子进程里，通过带回执的 IPC 请求系统侧截图。**扩展回执消息、加一个可选的 `data` 字段**，而不是新增一种"响应"消息。
- `playwright-core`（不捆绑 chromium）+ **懒加载 import**：服务启动不依赖 chromium。启动浏览器前先用 `executablePath()` + 文件存在性检查做预检——Playwright 的启动失败报错文案随版本变化，靠匹配文案很脆。
- **两个安全洞**：(1) 截图 URL 必须同时限制 host **和 port**（只允许项目配置的 dev server 端口）。否则 agent 可以把系统自己的 API 页面截成 PNG 写进 worktree——一条数据外泄通道。(2) **系统侧的工具不得成为 sandbox 旁路**：系统进程没有 sandbox，如果只校验"输出路径在 worktree 内"，agent 就能借系统的权限写任意源码文件。输出路径的校验必须**镜像 agent 的有效写范围**，并且与 sandbox 配置**共用同一个函数 / 常量**——"两份实现会漂移，一个共享函数不会"。

### 14.3 Dev server 的生命周期

- 否决"让 agent 自己跑 `pnpm dev`、解析 stdout 找端口"：并发时端口发现有竞态；agent 退出后 dev server 归属不明；冷启动编译 5–30 秒超出截图的重试包络。改为由用户声明、系统持有。
- **必须杀进程组**：`shell: true` 起的是 shell，真正的 dev server 是孙进程（Vite / Next / Turbopack 都会 fork 常驻编译 worker）。只 SIGTERM shell 会泄漏孙进程，它继续占端口，下一次运行就 `EADDRINUSE`。用 `detached: true` + `process.kill(-pid, 'SIGTERM')`，宽限后 SIGKILL。服务的全局停机逻辑也要遍历这些进程组。

### 14.4 取证 agent 的"只读"保障：worktree 审计

三层：按 profile 的 git 变更类 deny（**不能加到全局 deny 里**——实现阶段明确要求 agent 提交代码）；网络只放 localhost；**退出时的持久化审计**作为解释器绕过的兜底。

- 只比较 HEAD 不够：会漏掉索引变化、未跟踪文件污染、**`.git/hooks/*` 的安装**（会在合并时以系统服务的权限触发——真正危险的提权路径）、`.git/config` 篡改。
- 用 **sha256 内容哈希**而不是 mtime：`touch -t` 一条命令就能还原 mtime，能装 hook 的 agent 顺手就能做。
- 快照**持久化到数据库**而不是放内存：放内存的话，服务中途重启会让审计静默失效。
- **审计的放行清单与 sandbox 的可写清单必须是同一个常量**（证据目录 + 各生态的构建缓存：`.cache`、`node_modules/.cache`、`.next/cache`、`.vite`、`.pytest_cache`、`__pycache__`、`target`、`coverage`……），否则写时放行、审计时误判。
- 审计是检测不是预防：发现污染只把结论标为失败，不自动回滚。

### 14.5 让证据活过 worktree

证据写在 worktree 里，合并后 worktree 被删，证据随之消失。方案：合并前搬到数据目录，并改写记录里的路径。边界：源目录必须是真实目录、树内不得有指向外部的 symlink（发现即视为污染证据，跳过搬迁）；搬迁失败只告警、不阻塞合并；快进失败则不搬。原则：**证据非关键，绝不阻塞合并的正确性**。

### 14.6 威胁模型要写下来

把 Chromium 放进系统服务进程扩大了攻击面：被攻陷的本地 dev server + 浏览器 0-day = 服务进程内的代码执行。接受这一点的论证：单用户、本机，跑服务的人就是跑 dev server 的人，没有跨越信任边界。"我们接受这个姿态；我们把它写下来，好让将来的评审者重新评估。"预留的演进路径：把浏览器抽成短命的 helper 子进程——因为截图工具从 agent 视角本来就是进程外的异步往返，替换内部实现是局部改动。

### 14.7 合并冲突恢复的四个设计取舍

1. **用任务的工作流类型分派**（"合并恢复"类型的任务跳过变基），而不是加一个 `skip_rebase` 布尔——类型已经能区分，再加 flag 等于把分派逻辑复制一份。
2. **传显式的 worktree 路径**，而不是 `reuse_worktree` 布尔 + 检查目录是否存在：后者有文件系统竞态——记录插入与 spawn 之间 worktree 被删，就会静默地去建一个新的，与"复用原分支上的提交"的意图正好相反。
3. **复用"提交实现"消息**，不新增 IPC 种类：协议零改动，走现成的实现审批路径。
4. "同一 Issue 最多一个进行中的恢复任务"的检查与插入放在**同一个同步事务**里（见 10）。
- 恢复任务必须从原任务显式拷贝 worktree 路径**和分支名**，漏掉分支名会让后续合并链路直接断。
- **sandbox 范围漂移风险**：恢复任务复用 worktree，可写范围必须以**任务记录上的 worktree 路径**为根。误传了项目路径，agent 就拿到了用户主仓库的写权限。要有一条行为测试作为门禁。
- 计划里有一处自相矛盾："手工修复后重试合并"到底是只做快进，还是重进完整的合并流程（变基为 no-op）——按测试用例应取后者。另一个未讨论的影响：它引入了"失败 → 合并中"这条重新打开终态的转换，会影响时间线、结束时间和并发计数。

---

## 15. 测试与验证方法论

- **Live 测试用环境变量门控**，不进默认测试；约定"任意一次绿就停，不为稳健性循环跑"。
- **事先约定止损线**：某一阶段约定"第 4 次同形失败就接受现状发布，把发现当作交付物"。避免在概率性失败上无限烧钱。那一阶段 4 次全败，产出的 3 条发现反而是最有价值的交付。
- **先提交再跑 live**：避免红 run 连带弄丢未提交的离线工作。
- **注定失败的 live 测试要无条件 skip 并写明解锁条件**，好过留一个"门控但必红"的测试。例外是刻意保留的"证伪门"（3.2），要在标题或注释里说明。
- **Research-first**：某一阶段规定第一个交付物"只调查、不写代码"，调查笔记出来后再重写后续的范围。它直接避免了实现一整套会被 SDK 静默忽略的规则。QA 在写测试脚手架前后各出一轮疑点 → 负责人写补充说明，被证明是高价值流程。
- **离线集成测试**：fork 一个"说 IPC 协议但不加载 SDK"的假任务运行器，确定性、零成本。
- **它的盲区**：三次 live smoke 分别一次性暴露了 3、5、3 个离线测试完全没抓到的生产 bug（工具未注册、fork 丢 loader、worktree 重复创建、spec 文件不存在也能提交、日志管道为空、扫描污染主干……）。单测注入的替身正好把 bug 盖住。
- **界面从未做过真实浏览器冒烟**（开发环境里没有浏览器，接受了"组件测试对等替代"）。未覆盖：纯 CSS、对话框叠层、focus trap、拖拽传感器的真实行为——11.4 的两个缺陷正属于这一类。重启时应先补一轮 E2E 冒烟。
- **写 spec 时凡涉及既有的联合类型，必须对照类型定义**：有一次凭记忆把一个枚举的取值写错了，被 QA 拦下。
- 测试用真实 SQLite + 临时目录，不 mock 数据库。用例命名 `TC-<范围>-<编号>`。

---

## 16. 已知实现缺陷清单（重启前先看）

> 均为【静态核实】，除非另注。产品语义层面的影响见 PRD 第 8 章。

| # | 缺陷 | 详见 |
|---|---|---|
| **高优先级** | | |
| 1 | 合并前重置会抹掉并行任务的成果和用户自己的提交；`reset --hard` 无"工作区干净"前置检查 | 4.6 |
| 2 | 已合并的 Issue 会被再次调度；失败 / 取消后隐式无限重试 | 8 |
| 3 | "按项目查询任务"通过 Issue 表关联过滤，扫描任务（不属于任何 Issue）被整体漏掉 → 扫描状态徽标、任务列表里的扫描行、Re-scan 的禁用态都失效；扫描任务的证据接口必然报"项目不存在" | — |
| 4 | 同一项目第二次扫描因分支重名而失败（扫描任务版本号恒为 1 + 分支从不删除） | 5.1 |
| 5 | 启动对账不含 `running:scan`：强杀后残留的扫描任务无法清除，永久阻止 Re-scan | 6.8 |
| 6 | 自评正文未落库；证据文件在合并前读不到（无 worktree 回退）；证据类型命名前后端不一致（服务存 `screenshot`，界面判断 `evidence-screenshot`，靠扩展名兜底） | 9 |
| 7 | Backlog 拖拽：前后端对"Backlog 集合"口径不同 → 常态 409；乐观更新不可见 | 11.4 |
| 8 | 调度器里 spawn 的 rejection 未兜底，可能导致服务崩溃 | 8 |
| **中优先级** | | |
| 9 | 合并到非主干分支要求用户手动检出该分支，失败原因被错误归类 | 5.3 |
| 10 | 全局默认模型未接入实现阶段与扫描重试；Issue 级模型覆盖只存不读 | 8 |
| 11 | 退出对账与启动前置失败不发状态变更事件 | 7.2 |
| 12 | "至少一个提交"检查对比的是项目主干而非 Issue 的目标分支 | 5.5 |
| 13 | spec 路径随标题漂移导致"spec 文件缺失" | 9 |
| 14 | agent 的过程数据（进度、模型输出、工具调用、token）不落库 | 6.7 |
| 15 | 通过 API Reject 运行中的任务不杀子进程，状态随后被改写 | 6.4 |
| 16 | Reject 路由未排除扫描任务；Retry 只拦"已归档"不拦"已完成"的 Issue——都会产生永远不被拾取的排队记录 | — |
| **低优先级** | | |
| 17 | 成本只取第一个模型，subagent 用不同模型时少算 | 1.8 |
| 18 | 归一化器每条消息只取首个 block | 1.7 |
| 19 | `maxTurns` 触顶被记为正常完成 | 1.3 |
| 20 | 设置页加载失败时停在无限 Loading；实时日志 buffer 不清空（重复行 + 内存无上限）；时间线可能出现重复节点；沙箱列表的空白行被原样保存 | 【推断】 |
| 21 | 一个与临时目录 symlink 相关的测试 flake 从引入起一直带到停工 | — |

---

## 17. 过期的注释与文档（以代码行为为准）

1. agent runner 的 sandbox 模块文件头仍写"runner 运行在 `bypassPermissions` 下"——实际早已是 `dontAsk`。同包的类型 JSDoc 仍说会注入 `permissions.allow / deny`——实际已改为原样透传到 `options.sandbox`。
2. sandbox resolver 的文件头把"注入主仓库路径到 `denyWrite`"描述为有效保护，未提它可能不生效（3.7）。
3. sandbox 模板文件的注释说 `~` / `./` 由 resolver 展开——resolver 里没有展开逻辑。
4. `AGENTS.md` 说琥珀色告警对应"扫描回收 / 合并前重置"两种情况——实际扫描回收发的是 info 级，只进时间线，不出横幅。
5. `AGENTS.md` 的构建说明仍写某条端到端 smoke "无条件跳过"——实际已改为环境变量门控。
6. `AGENTS.md` 的状态记录停在"项目任务列表 + 重试"；之后的 Issue tags、目标分支、看板 tag 筛选、forward-port 提示、合并流程加入变基、`generic` 模板改为不设限、API 路由加命名空间等都没有记录。
7. resolver 里说 `excludedCommands` "原样透传"，runner 里是 warn 后丢弃——两层各说各的，最终效果是忽略。
8. `TC-2D-LIVE-002` 的标题与断言表达的是被证伪的预期（3.2）。
9. Proof of Work 计划文档内部残留多处新旧稿矛盾（结论取值、审计比对对象、deny 规则写法、触发方式等），以各单元的 Approach 和 "Key Technical Decisions" 为准。

---

## 18. 来源

- `kb/plans/`：MVP-1 设计、Proof of Work 计划、合并冲突恢复计划、多版本并行开发计划。
- `kb/notes/`：Claude Code 调用方式调研、Agent SDK API pinning、sandbox enforcement 调查、sandbox 与 worktree 隔离分析、首次 live smoke 记录、paseo.sh 调研。
- 各阶段的 spec 与复盘报告：已从仓库移除，保存在 git 历史里（提交 `e7eee32` 的父提交，路径 `kb/team/`）。其中复盘报告的 Findings 一节密度最高。
- 关键源码位置：`pkgs/agent-runner/src/claude-code.ts`（SDK 调用的最终形态）、`apps/daemon/src/task/merge.ts`（合并流程）、`apps/daemon/src/task/spawner.ts`（子进程运行时）、`apps/daemon/src/task/lifecycle.ts`（状态转换）、`apps/daemon/src/supervisor/`（调度）、`apps/daemon/src/sandbox/resolver.ts`、`apps/daemon/src/task/scan-copy-back.ts` 与 `scan-rescue.ts`、`pkgs/agent-runner/test/sandbox-live.test.ts`（sandbox 的 live 判别测试骨架）。



