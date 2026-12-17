---
created: 2026-12-16
tags:
  - agy
  - dispatcher
  - sessions
---

# 第一期：设备上跑通 agy 会话

总 plan：[index.md](index.md)。报文和实测依据：[指南](../../notes/2026-11-19-agy-integration-guide.md)。

## PRD

### 目标

设备能用 agy 跑一条完整的会话。这一期用户在界面上看不到变化。

### 验收标准

1. 真实检查脚本里，agy 会话能开始、回答、在回合中接住追加的输入、被打断后接着回答、停止。
2. 停掉或强制结束 Dispatcher 后，工作中的 agy 会话自己恢复，模型和原来一样。
3. 命令失败显示为失败，文件改动显示文件名和增减行数。
4. agy 会话能调用 Vibench 给的工具；Server 短暂停机时，调用不会变成结果不明。
5. 结束后没有残留的 agy 进程。
6. 由 launchd 启动、没有任何代理变量时，agy 会话能登录、列出模型并正常回答。
7. 现有的 Claude 和 Codex 测试照常通过，界面上选不到 agy。

### 不做的事

规划模式、提问表单、额度读取（第三期）。这一期收到规划模式的启动请求就拒绝。

## Tech Design

### 方案

新增 `apps/dispatcher/src/agents/agy/` 和 `packages/sessions/src/adapters/agy/`。驱动管进程、握手和「回合什么时候结束」，适配层把消息读成时间线。

关键决策：

- **驱动自己发出回合的开始和结束**。agy 没有这两个事件，只有每个 `session/prompt` 的返回；追加输入时前一个会提前返回（指南 5.2）。只有驱动知道还有几个没返回。
- **写出 prompt 就算 agy 收下了**，不等返回。等返回就要等到回合结束。
- **会话拿到全部权限**，仍收到权限请求时（agy 以后改了行为），驱动直接选允许的那一项并记警告，不让会话挂住。
- **`agent.inspect` 用 `agy models`**，不建会话。
- **只给出 `gemini-` 开头的模型**，在驱动里筛，Server 和界面不用再判断。

### 数据变动

- `agent` 的取值加 `agy`。这些列在 SQLite 里没有 CHECK，**不需要迁移**；改完在 `apps/server` 和 `packages/sessions` 运行 `pnpm db:generate` 确认没有生成东西。
- 设备的 `dispatcher.toml` 加两项：

  | 配置 | 环境变量 | 缺省 |
  |---|---|---|
  | `agy_path` | `VIBENCH_AGY_PATH` | 从 PATH 找 `agy` |
  | `agy_proxy` | `VIBENCH_AGY_PROXY` | 直连。设了就用它，格式和 `claude_proxy` 一样，`none` 等于不设 |

- Vibench 根目录下加一个 `agy/` 目录，里面只有 `.agents/skills.json`，用来隐藏 herdr 的 skill。路径加进 `packages/home`。

### 接口变动

- `packages/protocol`：`agentIdSchema = z.enum(['claude', 'codex', 'agy'])`，`PROTOCOL_VERSION` 取合入时的下一个（现在是 32）。示例消息加一份 agy 的 `agent.inspect` 命令和结果。
- `packages/http`：`AgentId` 加 `'agy'`，`API_VERSION` 加一并追加指纹。请求校验（`apps/server/src/http/schemas.ts`）这一期仍只收 `claude` 和 `codex`。
- 驱动报给会话包的消息（`session.message`）有两类：
  - agy 的 `session/update` 原文，见「逻辑变动」里的筛选。
  - 驱动自己的：

    ```ts
    { method: 'vibench/turnStarted', params: { turnId: string } }
    { method: 'vibench/turnEnded', params: {
        turnId: string;
        inputIds: string[];              // 这个回合处理的输入
        stopReason?: string;             // agy 最后一个返回的原文
        interrupted: boolean;            // 是我们打断的
        error?: { code?: number; message: string };
        usage?: JsonObject } }
    { method: 'vibench/compacted', params: { turnId: string } }
    ```

- `AgentDriver` 加可选的 `mcpCallLimitMs`：这个 Agent 一次 MCP 调用最多等多久。agy 为 180 秒。

### 风险与待定

- `session/new` 出现过 47 秒和不带 `models` 的返回，各一次。期限放到 60 秒；缺 `models` 时在同一个进程里再建一次，仍缺就以「agy 没有返回模型目录」失败。不当成模型不存在。
- **launchd 下没试过**：钥匙串和直连都可能和终端里不同。驱动能跑通以后就验证，不留到最后；不通就停下报告，由用户决定要不要设 `agy_proxy`。
- 会话包的启动期限是 120 秒（`packages/sessions/src/host.ts`），60 秒放得下。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- 驱动的接口在 `apps/dispatcher/src/agents/interface.ts`。Codex 的实现是 `agents/codex/` 下的 `driver.ts`、`handshake.ts`、`contracts.ts`、`transport.ts`，在 `main.ts` 的 `additionalDrivers` 里注册。
- `StdioTransport` 管按 LF 分帧、进程组、进程登记和请求配对。它关闭时关 stdin 后马上发 SIGTERM；报错文字写死了 Codex；帧里没有 `jsonrpc` 字段；每个请求有 25 秒期限。
- 会话包按 agent 取适配层：`context.ts` 的 `views` 和 `readers`。`ingest.ts:140`、`:459` 用 `agent === 'codex'` 决定回合的回复从哪来。
- MCP 调用经设备上的中继（`agents/mcp-relay.ts`），Server 够不着时最多留住 10 分钟，加上转发 60 秒。claude 和 Codex 的调用期限都调到了 690 秒，agy 的 180 秒改不了。

### 逻辑变动

**协议和类型（单独提交）**：先示例消息，再 zod，再 `pnpm gen:schema`。然后补全因此报错的 `Record<AgentId, …>` 和写死的联合类型：`dispatcher.ts:305`、`local-runner.ts`、`session-manager.ts`、`sessions/src/remote/check.ts:15`。**`orphans.ts:373` 不会报类型错误，漏了它 agy 进程就不会被回收。** `registry.ts` 里先不注册。

**传输**：把 `codex/transport.ts` 里通用的部分提到 `agents/stdio-rpc.ts`，参数是名字、命令行、要不要 `jsonrpc` 字段、关 stdin 后等多久再发 SIGTERM（Codex 0，agy 2 秒）。`session/prompt` 不设期限。Codex 的行为不变，由现有的 `codex-transport.test.ts` 守着。Codex 现在新会话启动失败，原因在同一个文件的 `service_name` 参数：修复它的改动先合入，再做这次提取；这里不顺手修。agy 的 stdout 里不是 JSON 的行跳过并计数，Codex 仍按错误处理。

**启动**（`agy/driver.ts`、`agy/handshake.ts`）：

1. 环境用 `agentEnvironment(env)`，去掉 `GEMINI_API_KEY`、`GOOGLE_API_KEY`、`GOOGLE_APPLICATION_CREDENTIALS`、`AGY_ADC_AUTH`、`GEMINI_HOME`，设 `AGY_CLI_DISABLE_AUTO_UPDATE=true`、`BROWSER=/usr/bin/false`，再去掉继承来的 `HTTP_PROXY`、`HTTPS_PROXY`、`ALL_PROXY`、`NO_PROXY`（大小写都去）；设了 `agy_proxy` 才加上 `HTTP_PROXY` 和 `HTTPS_PROXY`。`agy models` 和探测用同样的环境。
2. 运行 `agy acp --dangerously-skip-permissions --add-dir <根目录>/agy`。
3. `initialize`，不声明 elicitation。
4. 新会话 `session/new`，`systemAppend` 放进 `_meta.antigravity.systemPrompt.append`；恢复用 `session/resume`，不重传 `systemAppend`。
5. 每次都 `set_model` 和 `set_mode accept-edits`，恢复后也要：agy 会回到默认模型。没给模型时用 agy 的默认；默认的不是 Gemini（用户可能在 agy 里改过），就用目录里第一个 Gemini。
6. 报 `started`，`agentSessionId` 是 agy 的 `sessionId`。`agentSessionId` 对应的会话不存在时，恢复失败并写明原因，不新建。

`assertSupported` 和 Codex 一样拒绝：只读权限、`cli`、`systemPrompt`、`mcpStrict`、`loadSettings: false`、受限的 `builtinTools`，这一期加上 `planMode`。

**输入和回合**（同一个会话对象里）：

| 动作 | 做法 |
|---|---|
| `send` | 没有进行中的 prompt 就先报 `turnStarted`。写出 `session/prompt` 就算送到，记下 JSON-RPC id 对应的 `inputId`。图片用 ACP 的 image 内容块，每次输入都可以带 |
| prompt 返回 | 还有别的没返回：只记下。全部返回：报 `turnEnded` |
| `interrupt` | 空闲时什么都不做，**不发 `session/cancel`**，它会结束用户让它开着的常驻命令。否则发 `cancel`，之后的 `send` 等被取消的全部返回再写出 |
| `compact` | 空闲时发 `/compact`，正常返回就先报 `vibench/compacted`，再报 `turnEnded` |
| `stop` | 关 stdin，等它退出，2 秒后 SIGTERM，再 SIGKILL |
| `stopTask` | `capability_unavailable` |

`turnEnded` 的结果：返回 `end_turn` 为完成；我们打断过且返回 `cancelled` 为打断；其他 `stopReason`、RPC 错误、没打断却返回 `cancelled` 都是出错。最后一段正文以 `⚠ agent executor error:` 开头也是出错，文字就是错误原因。

**报出去之前的筛选**：设备库里每条消息是一行，所以驱动

- 把同一个 `messageId` 的连续正文合成一条，遇到别的消息、ID 变化或回合结束时报出；
- 丢掉思考、命令列表、设置变化，以及 `status` 不是 `completed` / `failed` 的 `tool_call_update`；
- 丢掉以 `⚠ API error (attempt` 开头的正文，写进日志；
- 工具输出的字符串超过 64 KB 时截断。diff 先算出增减行数放进 `added`、`removed`，再去掉两边的全文。

**适配层**（`packages/sessions/src/adapters/agy/`）：

- `view.ts`：正文、工具、回合结束、上下文占用（`usage_update` 的 `used` / `size`）、压缩。工具失败看 `status` 和 `exit_code`。摘要：命令取 `CommandLine`，编辑和写文件取文件名加增减行数，读文件取文件名，MCP 取 `ServerName` 和 `ToolName`。
- `turns.ts`：`handled` 直接用 `turnEnded.inputIds`，归属是确定的。回复取回合里最后一段正文。`ingest.ts` 的两处判断从「是 Codex」改成「不是 Claude」。
- `fileTraces`：`edit_file`、`write_file` 的 `Path`，`run_command` 的 `CommandLine`。
- `context-usage` 和 `store.ts` 的 `percentOf`：agy 直接用 `used / size`，不套 Codex 的基线。agy 不报提示词缓存的有效期，`promptCacheExpiresAt` 为 null。
- `decline.ts`：agy 这一期没有请求，走到就抛错。

**MCP 中继**：`register` 收一个留住的上限。给 agy 时是 `mcpCallLimitMs` 减去转发的 60 秒，再减 20 秒，也就是 100 秒。这样总是中继先回答，agent 看到的是「连不上」，而不是自己超时、不知道工具做了没有。

**`agent.inspect`**：`agy --version` 取版本，`agy models` 取目录，只留 `gemini-` 开头的，按末尾的档位归成模型族和 effort。`agy models` 失败时，用临时的 `--gemini-dir` 起一次 `agy acp` 调 `session/new`：返回 `-32000` 就是没登录，别的算检查失败。不按 stderr 的文字判断。`account` 为 null。

**其他**：`privacy.ts` 的 `agentEntries` 加 agy 读的路径（`~/.gemini` 下的 `config`、`GEMINI.md`、`antigravity-cli/settings.json`，以及 `~/.agents/skills`）。`AgentDeadlines` 按 agent 给启动期限。

### 实施步骤

- [x] 协议示例消息、取值、版本，`packages/http`，类型补全；单独提交
- [x] 提出共用的传输层，Codex 的测试原样通过
- [x] 假 agy：Bun 脚本，实现用到的方法，按 prompt 里的指令制造各种情形，记下收到的每一帧
- [x] 驱动，先写测试
- [x] 用真实报文录一组 `packages/sessions/test/fixtures/agy-*.json`，再写适配层
- [x] MCP 中继的上限
- [x] `sessions-real.ts` 支持 agy，跑一遍真实检查
- [x] launchd 下的直连检查
- [x] 同步 master，取版本号，重跑指纹和 schema（协议 34，`API_VERSION` 123）
- [x] 文档，`pnpm test --changed`、`pnpm typecheck`

### 测试与验证

**驱动**（`apps/dispatcher/test/agy-driver.test.ts`，对着假 agy）：

- 追加输入：两个 prompt 只有一个回合，`inputIds` 两个都在。
- 打断后马上发送：下一个 `session/prompt` 在被取消的那个返回之后才写出。空闲时打断不发任何帧。
- 用固定种子随机排列「发送、打断、返回、退出」：回合的开始和结束总是成对，每条输入最多属于一个回合。
- 恢复后重新设模型；`session/new` 缺 `models` 时再试一次；未登录。
- 环境变量：API Key 去掉了；`agy_proxy` 不设、设成 `none`、设成地址三种，Dispatcher 自己带着代理变量时也一样。
- 目录里有第三方模型时只剩 Gemini；agy 的默认模型不是 Gemini 时换成 Gemini。
- 进程登记能被读回来，Dispatcher 重启后能回收 agy 的进程组。

**适配层**：录下的报文对照预期的时间线；非零退出码是失败；正文合并。

**MCP 中继**：用假时钟，Server 停着时 agy 的调用在 160 秒内得到回答，claude 的仍是 10 分钟。

**真实检查**：`bun src/cli/sessions-real.ts agy`，跑 `base`、`kill`、`restart`、`agent`、`resend`、`image`，模型用 `gemini-4-neon-low`。这个脚本会换掉 HOME，agy 会因此丢登录，所以给它一个包装脚本当 `agy_path`：还原 HOME，并给 `acp` 加上临时的 `--gemini-dir`。

**launchd 下的直连**：写一个临时的 LaunchAgent（`gui/<uid>`，标签用 `com.vibench.agy-check`），环境里没有代理变量，运行一个小脚本：用这一期的驱动做一次 `inspect`，再开一个会话问一句话。用临时的 `--gemini-dir` 和 cwd。结果写进任务的 `tmp/` 目录，完成后 `bootout` 并删掉 plist。不动 live 的服务。

核对清单（`kb/docs/reliability-checklist.md`）预计命中 R2、R3、R5、R8。
