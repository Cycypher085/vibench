---
created: 2026-12-16
tags:
  - agy
  - plan-mode
  - quota
---

# 第三期：Antigravity 的规划审阅、提问和额度

总 plan：[index.md](index.md)。依赖第二期：[agent-choice.md](agent-choice.md)。

## PRD

### 背景

前两期之后，Antigravity 能做日常的开发会话，但规划模式选不了，提问是一段普通文字，也看不到还剩多少额度。

### 功能与交互

**规划模式**

- 选 Antigravity 时可以开规划模式。它交出的计划和 Codex 的一样进入审阅：看全文、批注、发回修改、选一个 Agent 执行。
- 发回批注后它在同一个会话里修订，产生下一个版本。
- 执行另开会话，和现在一样。

**提问**

- Issue 的会话里，Antigravity 的提问显示成提问卡片，单选、多选、自填都能答，回合在等回答期间保持打开。
- 用户打断、取消提问、会话恢复后再回答，表现和 Codex 一样。
- Coordinator 的 Worker 仍然用文字提问，交给 Coordinator 处理。

**额度**

- 设备页和选择 Agent 的地方显示 Gemini 的额度：5 小时和 7 天两个窗口，写出已用比例和重置时间。第三方模型的那一组不显示，因为选不到。
- 会话每次结束回合后更新，最多 5 分钟查一次。查不到就保留上次的数字和时间，不影响会话。

### 不做的事

额度用完后的自动等待和继续，见总 plan。

### 验收标准

1. 规划模式的 Issue：看到计划全文，批注发回后得到第二版，批准后开始执行。
2. 一次带单选和多选的提问，回答后 Antigravity 复述的内容和选的一致；自填的答案也能收到。
3. 提问等待时重启 Dispatcher，回答之后会话能接着做。
4. 额度和终端里 `agy usage` 显示的 Gemini 一组一致。

## Tech Design

### 方案

- **计划**：agy 用 `write_file` 写计划文件（指南第 7 节）。适配层认出它，交给会话包已有的 `planCandidate` 流程，也就是 Codex 走的那条：回合成功结束后变成 plan 请求。
- **提问**：声明 `elicitation.form`，把 `elicitation/create` 转成提问请求，按 JSON Schema 拼回答。只在会话可交互时声明（`interactive` 不是 false），所以 Coordinator 的会话仍以文字提问。
- **额度**：回合结束后驱动运行一次 `agy usage --json`，把结果作为消息报出。

### 数据变动

无。额度的窗口名用 agy 的 `id`：`gemini-5h`、`gemini-weekly`。`3p-` 开头的丢掉。

### 接口变动

- 驱动多一种消息：`{ method: 'vibench/agyUsage', params: { buckets: [...] } }`。
- `elicitation/create` 作为 `session.request` 报出，`name` 是原方法名，`input` 是原参数。
- `agyAdapter.capabilities.planMode` 和 `questions` 改成 true。能力的取值变了，`API_VERSION` 加一。
- `PROTOCOL_VERSION` 加一：设备的行为变了。

### 风险与待定

- **先验证**：自填的 `q1_other` 怎么和选项一起传；提问放几个小时后回答还有没有效。不行的话，等待超过验证过的时间就按 Codex 的做法，打断后把回答作为消息发出。
- **agy 认为什么是计划由它自己决定**。规划模式的回合结束时没有写计划文件，就当普通回复，用户可以继续说。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

- `packages/sessions/src/requests.ts` 的 `agentPlans`：在规划模式的会话里，`completedTurn.successful` 时从这个回合的事件中找最近的 `planCandidate`，要求 `turnId` 相同。
- Codex 的提问：`packages/sessions/src/adapters/codex/requests.ts` 读，`apps/server/src/agents/codex/adapter.ts` 编码回答。
- 取消提问时，`issue-sessions/commands.ts` 的原生回答是「Claude，否则 Codex 的格式」。

### 逻辑变动

**设备**

- 驱动：`assertSupported` 不再拒绝 `planMode`；规划会话 `set_mode plan`，恢复后也是。`answer` 按字符串 id 回复；打断或进程退出时报 `request_cancelled`。
- 工具消息里加上当前的 `turnId`，适配层靠它对上 `completedTurn`。
- 额度查询在驱动对象上，所有会话共用一个时间戳，不并发；用和会话一样的环境变量；失败只写日志。

**适配层**（`packages/sessions/src/adapters/agy/`）

- `view.ts`：`write_file` 完成，且 `ArtifactMetadata` 的 `RequestFeedback`、`UserFacing` 都为 true，就给出 `planCandidate`，内容取 `Content`。同一回合写了几次，取最后一次。第一期截断长输出时不能截断它。`turnEnded` 给出 `completedTurn`。
- `requests.ts`：`oneOf` 是单选，`array` 加 `anyOf` 是多选，`<题>_other` 表示允许自填，问题的 ID 用属性名。认不出的形状回 `{action: 'cancel'}`，并在时间线上写明。
- `quota.ts`：已用比例是 `1 - remaining_fraction`，为 0 时状态是 `rejected`。
- `decline.ts`：`{action: 'cancel'}`。

**Server**

- `agents/agy/adapter.ts`：`answerQuestion` 回 `{action: 'accept', content}`；只写了整体想法时和 Codex 一样先打断再发消息；`revisePlan` 发消息。
- `commands.ts` 的取消按 agent 选格式，agy 用 `{action: 'cancel'}`。
- `packages/prompts` 的 `sessions/replies.ts`：恢复后的回答和批注，agy 用和 Codex 同样意思、不提 Codex 工具名的文字。

**Web**：`lib/devices.ts` 的 `quotaWindowLabel` 加两个窗口名。

### 实施步骤

- [ ] 用实验脚本验证自填答案和长时间等待，结果写回指南
- [ ] 规划：适配层、驱动、Server
- [ ] 提问：读取、回答、取消、恢复
- [ ] 额度：驱动、读取、显示
- [ ] 走查
- [ ] 文档，`pnpm test --changed`、`pnpm typecheck`

### 测试与验证

**自动测试**

- 计划：录下的规划报文得到一个候选，`walkthrough.md` 不算；一个回合写两次取后一次；被打断的回合不产生计划。
- 提问：读出来的题目再编码成回答，每个值都在请求的 schema 允许的范围里，用固定种子随机生成单选、多选和自填。
- 额度：两个窗口、没有重置时间、剩余为 0、第三方的一组被丢掉；5 分钟的间隔用假时钟。

**走查**（`stack up --agy`）：第 14、15、15C、16、17 步换成 agy；设备页的额度和 `agy usage` 对照一次。

核对清单预计命中 R1、R2、R3、R5、R7。
