---
created: 2026-12-17
tags:
  - codex
  - dispatcher
  - sessions
  - coordinator
---

# 第二期：用 Codex 运行 Coordinator

总 plan：[index.md](index.md)。驱动和会话包的部分可以和[一期](shared.md)同时做；开放和冒烟检查等一期做完。

## PRD

### 目标

只登录了 Codex 的人能开 Coordinator，体验和 Claude 相同。

### 功能与交互

- 总 plan「三家必须一样的」九条全部成立。
- **额度用完**（用户已定）：和 Claude 一样显示「等待额度」，到重置时间自动继续；没有重置时间时请用户处理。Codex 的 Worker 和 Issue 会话也跟着有了这个行为。
- **每条消息都能带图片**，不再只限第一条。对 Codex 的所有会话生效。
- **个人说明**：`~/.codex/AGENTS.md` 仍会被读到，向导里有说明。

### 验收标准

- [ ] 九条都有真实 Codex 的证据。
- [ ] 一批输入处理完，只产生一次尝试，没有被标成「不确定」，也没有重发。
- [ ] 回合进行中追加的消息，归到实际处理它的回合。
- [ ] 额度用完的错误被认成等待额度。用录下来的报文验证，不真的用光额度。
- [ ] Codex 的 Worker 和 Issue 会话照常工作，它们的工具、说明和技能一个不少。
- [ ] 「工具面检查」通过，并且故意去掉一个开关时会失败。
- [ ] `coordinator-smoke --agent codex` 通过。

## Tech Design

### 隔离（`apps/dispatcher/src/agents/codex/`）

驱动现在拒绝四个选项，改成翻译。以下是在 0.178.0 上实测有效的组合：

| 选项 | 翻译成 |
|---|---|
| `systemPrompt` | `thread/start` 的 `baseInstructions`，同时 `developerInstructions: ''` |
| `loadSettings: false` | `project_doc_max_bytes: 0`，`skills.include_instructions`、`include_environment_context`、`include_permissions_instructions`、`include_apps_instructions`、`include_collaboration_mode_instructions` 都是 `false`，`cloud.skills.enabled: false` |
| `mcpStrict` | 用 `config/read` 读出用户配的 MCP 服务器，逐个 `mcp_servers.<名字>.enabled=false` |
| `builtinTools: none` | `environments: []`，`web_search: 'disabled'`，`agents.enabled: false`，`features.multi_agent_v2: false`，`tools.update_plan.enabled: false`，`tools.experimental_request_user_input.enabled: false`，以及一组 `features.*: false` |
| `builtinTools: read_bash` | 同上，但留下 `environments` 和执行命令的工具，并读项目的 `AGENTS.md` |
| `mcpServers[].required` | `mcp_servers.<名字>.required=true` |

- 要关的 `features.*` 清单在 `tmp/2026-12-17-multi-agent-router/lab/off.ts`，另有 `model_catalog_lookup`、`model_catalog_in_context`。搬进代码时放在一个文件里，写明对应的 Codex 版本。
- **工具直接可调**：`features.code_mode = { enabled: false, direct_only_tool_namespaces: ['mcp__<服务器名>'] }`，名字取自传进来的 `mcpServers`。不加这条，Coordinator 的工具会变成要先搜索才能用。
- 只有请求了这些选项的会话才加，Worker 和 Issue 会话的启动参数逐字不变。
- 恢复时 `thread/resume` 传同一组设置。实测新进程里提示、工具和 MCP 都还在。
- `read_bash` 这一行没有实测过，实施第 1 步先验证。「只读」靠说明约束，`apply_patch` 去不掉也可以接受。

### 输入归属

- **驱动**：`turn/start` 和 `turn/steer` 都带 `clientUserMessageId`，值是 `send` 收到的 `inputId`。没有 `inputId` 时不带。
- **会话包**（`adapters/codex/turns.ts`）：`userMessage` 条目的 `clientId` 记入 `mentioned`；回合结束时，把这个回合里出现过的 `clientId` 列进 `handled`。条目上有回合号，跨消息要记住，做法参照 Claude 的读取器。
- 只认主线程的条目，子 agent 的不算。
- **旧版本的设备或升级前的回合**没有编号：这时 `handled` 不给，退回现在的推断，不能给空列表。空列表的意思是「一条都没处理」。

### 图片

去掉 `packages/sessions/src/input.ts` 里 Codex 只有第一条能带图片的限制，同步改 `kb/docs/dispatcher-protocol.md` 里的这条规则。先搜一遍 Server 和 Web 有没有照这条规则另做的判断。驱动的 `sendNow` 已经支持，实测第二个回合的图片模型看得到。

### 额度

- `adapters/codex` 的回合读取：`turn.error.codexErrorInfo` 是 `usageLimitExceeded` 时，结果记成 `usage_limit`。
- 重置时间取最近一次额度观测里用满的那个窗口。没有就按现有规则请用户处理。
- 等待、到点继续、超过 24 小时交给人，都是会话包现有的逻辑，不另写。

### MCP 没连上

`required=true` 时 Codex 会直接拒绝 `thread/start`。驱动把这个错误报成 `mcp_not_connected`，走现有的「启动失败、可重试」。会话包里「Codex 和 agy 判断不了」的分支不用改。

### 其他

- 自带工具的读取口：`mcpToolCall` 条目带 `server` 和 `tool`，直接回答。
- `PROTOCOL_VERSION` 加一：设备侧的行为变了。
- Router 的会话设了 `interactive: false`，Codex 的提问工具已经关掉。GPT-6.2 起的模型（`gpt-6.2-sol`、`gpt-6.2-astra`、`gpt-6.3-astra`）会多一个 `send_message_to_user_async`，开关去不掉，**接受**：
  - 它只是提前发一段话，碰不到文件、命令和网络。Codex 把它报成同一回合里的一条普通 `agentMessage`，不用另写处理。
  - `gpt-6.2-sol` 和 `gpt-6.3-astra` 实测共 15 批，没有一次主动用它。
  - 真用了的话，一个回合里会有两条 `final_answer`，Thread 只显示最后一条，前一条只在会话记录里。走查时数一下，出现过再改成合并显示。

### 工具面检查

`apps/dispatcher/scripts/codex-surface.ts`，不花额度：起一个假的模型接口，用 Router 的选项开一个真实的 Codex 会话，截下它发给模型的请求，核对：

- 系统提示就是传进去的那份；
- 工具只有 `exec`、`wait`、传进去的 MCP 工具，允许但不要求有 `send_message_to_user_async`。按工具名放行，不按模型名列，别的多出来的工具一律算失败（包括 `clock`、`request_user_input_async`）；
- 没有项目和用户的 MCP 服务器、技能、项目说明。

做法在 `lab/fake-openai.ts` 和 `lab/c1-tools.ts` 已经试通。注意 GPT-6 的工具在 `input` 里类型为 `additional_tools` 的条目中，不在 `tools` 字段。什么时候跑写进 `verification-steps.md`：升级 Codex 之后、改了这份开关清单之后。

### 实施步骤

- [ ] 1. 验证 `read_bash` 的组合；录下归属、额度错误、MCP 拒绝启动的真实报文作为测试夹具
- [ ] 2. 输入归属（先写测试）
- [ ] 3. 隔离选项和工具面检查
- [ ] 4. 图片、额度、`mcp_not_connected`、自带工具的读取口
- [ ] 5. 协议版本（单独提交），设备上的真实检查
- [ ] 6. 一期做完后：`ROUTER_AGENTS` 加 `codex`（单独提交），走查和冒烟检查
- [ ] 7. 文档

额度用完的真实报文现在没有。第 1 步按 Codex 自己生成的类型定义构造，并在测试里注明不是录音。

### 测试与验证

- **先写的测试**
  - 归属：一条、回合中追加一条、打断后再发、子 agent 的消息混在中间、没有编号的旧报文。加固定种子的 property test：任意顺序的发送、追加和打断，每条输入最多归到一个回合。
  - Router 端到端（用替身会话）：Codex 的一批处理完只有一次尝试。**这一条先在现在的代码上看到它失败。**
  - 驱动：不带四个选项时，启动参数和改动前逐字相同；带上时符合上表；用户配了几个 MCP 服务器、一个都没配。
  - 额度：有重置时间、没有、超过 24 小时。
- **命令**：相关文件；`apps/server/src/cli/sessions-real.ts codex`；工具面检查；收尾 `pnpm test --changed` 和 `pnpm typecheck`。
- **核对清单**：R1、R2、R5，其余按打印的命中项。
- **走查**（`pnpm stack`，`gpt-6.2-sol` medium）：总 plan 表里的 C0–C3、C5、C6、W3、W4、W5、W7、Y4，`coordinator-smoke --agent codex`。另开一个普通的 Codex Worker 和一个 Codex Issue，确认它们仍有命令行、技能和项目说明。
