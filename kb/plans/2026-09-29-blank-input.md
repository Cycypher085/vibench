---
created: 2026-09-29
tags:
  - server
  - web
  - validation
  - plan
---

# 任务说明：拒绝只有空白的输入

> 执行者：`blank-input` tab。在当前 checkout 的 master 上直接工作，不开 worktree，不开分支。
> 写这份说明的是负责统筹的会话（`vibench: fable`，tab 4）。标明"用户决定"的是用户定的，其余是我定的；你有依据认为我定错了，照你认为对的做，并在会话总结里写明。
> 开始前阅读：`AGENTS.md`、`apps/server/README.md`、`apps/web/README.md`、`kb/notes/2026-09-28-server-api-feedback-web.md` 第 8 条、`kb/docs/acceptance.md`、`kb/plans/2026-09-28-mvp-prd.md` 5.1 和 5.2。

## 背景

Server 对标题、description、消息的校验是 `z.string().min(1)`，只有空格或换行的内容也能通过。Web 按任务说明跟着 Server 的规则，只拦空字符串。

后果：只有空白的标题在列表里是一行看不见的条目；只有空白的 description 和消息会原样发给 claude，没有意义，还可能让回合直接出错。

## 目标

标题、description、验收标准、追加的消息只有空白字符时，Server 拒绝，Web 在提交之前就告诉用户并且不让提交。用户写的内容仍然一个字符都不改。

## 完成的标志

- Server 和 Web 各有行为测试覆盖下面"规则"里的每一行，先于实现写好，全部通过。
- `apps/e2e` 的 S1（description 带首尾空白、空行和特殊字符，claude 收到的与它一字不差）仍然通过。
- 根目录 `pnpm test` 和 `pnpm typecheck` 通过。
- 按 `kb/docs/acceptance.md`"什么时候做哪一种"的表，做完这次改动对应的那几项，截图和日志归档在 `tmp/2026-09-29-blank-input/`。
- `apps/server/README.md` 写明了新规则。
- 会话总结写在 `私有归档·2026-09-29-blank-input.md`。

## 已经定下的事

| 问题 | 决定 | 谁定的 |
|---|---|---|
| 只有空白的标题和 description | 拒绝 | 用户 |
| 追加的消息、验收标准 | 同样拒绝（用户的原话是"暂时同理"，以后可能调整，所以判断的逻辑集中在一处） | 用户 |
| 什么算"只有空白" | 字符串里没有任何非空白字符，即 `/\S/` 匹配不到。零宽字符不算空白，这是有意的简化 | 我 |
| 要不要顺便裁剪首尾空白 | 不要。校验只判断，保存和发送的内容与用户写的一字不差。这是 AGENTS.md 的"用户写的内容原样发送" | 已有规则 |
| 验收标准没有填 | `null` 和以前一样表示没有设置。只有空白的字符串被拒绝，Server 不把它悄悄当成 `null`，因为那等于替用户改了内容 | 我 |
| 恢复会话时附带的消息 | 不带消息仍然允许；带了就按消息的规则 | 我 |
| 项目名称 | 同标题：填了但只有空白时拒绝。理由相同，列表里会出现看不见的一行 | 我 |
| 预览接口 | 不变，什么内容都照常返回预览。预览只是显示会发送什么，拦截由表单和创建、修改接口负责 | 我 |
| 数据库里已有的数据 | 不迁移。已有的只有空白的标题留着，修改这个 Issue 时要求改掉 | 我 |
| 用户名和密码 | 不动 | 我 |

## 规则

| 字段 | 接口 | 只有空白时 |
|---|---|---|
| 标题 | 创建、修改 Issue | 400 `invalid_request`，`message` 指出是哪个字段 |
| description | 创建、修改 Issue | 同上 |
| 验收标准 | 创建、修改 Issue | 同上；`null` 允许 |
| 消息 | 追加消息、恢复会话 | 同上；恢复时不带消息允许 |
| 项目名称 | 添加项目 | 同上；不填允许 |

对应的 schema 都在 `apps/server/src/http/schemas.ts`。

Web 这边：

- 表单在提交前用同样的规则判断，按钮是否可用、快捷键发送是否生效都跟着这个规则。规则写在一处，不要每个表单各写一遍。
- 提示的文案和样式按 `apps/web/DESIGN.md`，不新增视觉元素，沿用现有表单的错误提示方式。
- Server 返回 400 时照常显示它的 `message`（Web 的判断漏掉的情况由它兜底）。

## 不在范围内

- 不改 `packages/protocol`、`apps/dispatcher`。
- `kb/known-issues.md` 里 Web 的其他问题（"提交中"时依赖列表多出一项、恢复时"发送"可以点）这次不修，即使你正好在改同一个文件。
- 不调整界面的设计。

## 怎么工作

- 先写行为测试，再写实现。
- 三个 agent 同时在这个 checkout 里工作。另外两个是 `m2-pretests`（改 `apps/dispatcher/test`、`apps/e2e`，跑真实 claude 的测试）和稍后启动的 `deploy`（改根目录的 `process-compose.yaml`、新增部署相关的文件）。
  - 只 `git add` 你自己改的文件，写出路径，不用 `git add -A` 或 `git add .`。
  - 根目录的 `pnpm test` 会跑到别人正在改的包。失败出在你没有改的目录时，先看 `git status` 确认是不是别人还没改完，是的话等几分钟重跑，不要去修。
  - `apps/e2e` 你只运行，不修改。它有问题时写进总结。
- 需要运行环境时按 `AGENTS.md`"本地开发环境"：验收走查用 `pnpm stack`，端口由系统分配，结束时清理。`process-compose` 的 `dev`、`demo` 两组先看是不是已经在运行，在运行就直接用，不要停掉或重启别人启动的。
- 用完浏览器后运行 `mac-dev-cleanup --only browser --min-age 2`，别的会话可能也在用浏览器。

## 限制

- 可以改的目录：`apps/server`、`apps/web`、`kb/notes/2026-09-28-server-api-feedback-web.md`（只更新开头的"处理状态"和第 8 条）、`kb/known-issues.md`、私有会话归档。
- 提交按目录分开：先 `apps/server`，再 `apps/web`，最后 `kb/`。提交说明用英文，风格看 `git log`。不 push。
- `kb/known-issues.md` 是三个 agent 都会改的文件。改它的时候改完立刻单独提交这一个文件。提交前 `git diff kb/known-issues.md` 看一眼，里面有别人的改动时不要还原，一起提交并在提交说明里写明。
- 不要改 `kb/next-up.md` 和根目录的 `AGENTS.md`，它们由统筹的会话在你完成后更新。

## 做完之后

1. 会话总结 `私有归档·2026-09-29-blank-input.md`，格式参考 私有会话归档 里已有的。必须写明：
   - 只有空白的 description 或消息真的发给 claude 会怎样。这一条目前只是推测（回合可能直接以错误结束），如果你在验证过程中顺手能确认，写下实际看到的；不要为了它专门去绕过校验。
   - 你自己做的决定，和你不同意这份说明的地方。
2. 范围之外的问题记到 `kb/known-issues.md`，不要自己去修。
3. 最后在终端里用几句话报告：结论、总结文件的路径、`tmp` 目录的路径。
