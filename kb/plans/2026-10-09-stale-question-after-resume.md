---
created: 2026-10-09
status: implemented-pending-real-acceptance
tags:
  - questions
  - recovery
  - server
  - web
---

# 会话继续后，将过时的提问转为只读

## 背景

用户在 dev Issue `iss_01M3P6E5S9P4GR9WPABGN1N5W2` 执行看板 Plan。Codex 执行会话 `ses_01M4FRBBXJ82QVBF7FPFZP9TCW` 曾提出“实施分支”问题，回答第一次提交因 Dispatcher 离线失败。Dispatcher 重启后原提问保留为 `pending + detached`。该原生提问为 `isBlocking:false`，会话自动收到 `Continue.` 并继续，随后遇到已修复的 JSONL 解析问题。用户后来手动恢复，Agent 已正常工作，旧提问却仍显示“等你回答”，选项、输入框及提交按钮都可操作。

现有 `answerQuestion → executeInteraction → deliverAsMessage` 支持把 detached 问题的回答作为消息发给恢复后的 Agent。因此这不是单纯残留的按钮：提交可能向正在进行的新工作发送过时回答。用户希望旧问题采用类似已回答卡片的只读展示，不再允许提交。

2026-10-09 用户最初要求只记录，随后明确授权在当前分支实施。与同 checkout 的 Preset Agent 协调文件范围，按文件和修改块分别提交。用户暂停 Claude 真实验收，本轮只执行离线测试和 Storybook 验收。

## 目标

当会话已经越过旧提问继续执行时，Server 将旧请求判为不可回答，页面同步切换为只读历史记录。成功送达才显示“已回答”；未送达而过期的提问显示“已失效”或“已作废”，不能假造回答成功。

用户已经填写的文字应保留并能查看、复制，明确标注“未发送的草稿”。需要补充说明时由用户主动在当前消息框发送，不能自动把旧草稿转成新消息。

## 已确认的实现位置

- `apps/server/src/domain/sessions/recovery.ts`、`ingest.ts`：断线时保留并 detach pending 请求；需要核对继续执行后请求何时过期。
- `apps/server/src/domain/sessions/service.ts`：`answerQuestion`、`executeInteraction`、`deliverAsMessage`，迟到回答的实际发送入口。
- `apps/server/src/domain/sessions/requests.ts`、`launch.ts`：请求状态变更及手动恢复时的输入。
- `apps/server/src/agents/codex/`：原生回合与请求事件归一化；业务判断继续放在 Server 通用层。
- `apps/web/src/lib/question.ts`、`features/timeline/QuestionCard.tsx`、`QuestionForm.tsx`：卡片状态和草稿。当前 QuestionCard 在不再等待时清理草稿，直接改成 cancelled 会丢掉用户尚未发送的文字，需要一起处理。
- `kb/docs/server-api.md`：已有 detached 问题可在恢复后回答的约定，实施时必须同步明确有效期边界。

## 规则与边界

以下是主 Agent 提出的实施方向，具体事件与状态字段在写测试前核对，不能用一条粗略规则覆盖所有情形：

1. **只重连、只恢复进程不等于问题过期。** 原生请求仍在等待，或恢复后尚未继续且保留等待语义时，维持现有可回答能力。
2. **已经独立继续的旧 detached 提问应过期。** 自动 Continue、用户带普通消息恢复或继续，且已确认开始新的工作后，旧问题不再作为等待入口；不能单凭点击恢复就提前作废。
3. **“提交答案并恢复”必须仍可用。** 用答案触发的恢复和新回合不能把正在提交的同一个请求误作废。已有 submission、送达未知、恢复失败等情况分别写测试，避免把不确定送达显示为成功或默默重发。
4. **非阻塞不等于立即过期。** 正常同一回合中允许 Agent 边工作边提问；不要因为任意工具输出或 `turnActive=true` 就关闭所有提问。应以请求所属原生回合和恢复后的继续边界等可靠证据判断。
5. **Plan 审阅不混用规则。** 本任务针对旧 question；不要破坏仍可审阅、批注和执行的 detached Plan，也不要改变已回答记录。
6. **Server 与 Web 一致。** 后端拒绝过期请求，不向 Dispatcher 下发答案或追加消息；旧页面提交得到明确错误并刷新卡片。重放事件、刷新、重连、多窗口最终呈现同一状态。
7. **处理已存在的遗留记录。** 修复不能只对未来事件生效。研究如何依据已保存事件安全识别当前这类旧请求，提供可测试、幂等的修复路径；不要直接按时间或 detached 标记批量作废全部问题，不直接手改用户数据库。

## 开发顺序与验证

1. 先阅读模块 AGENTS.md、Dispatcher 协议、Server API、Storybook 和验收文档。先确认没有其他 Agent 并行修改相关代码，留在当前分支。
2. TDD：复现“提问 → 回答离线失败 → detached → 恢复并继续 → 旧问题仍可提交”，断言错误行为；覆盖上面的等待、回答恢复、送达失败/未知、正常非阻塞请求与 Plan 边界。按实际需要让 Claude 和 Codex 两种原生事件通过通用业务规则。
3. 修复 Server 状态变化、推送和回答接口的重检，确保请求作废与提交并发时不误标已回答、不把过期答案送到新工作。
4. Web 复用历史问题卡片的视觉结构，移除失效问题的选择、编辑、提交控件，显示明确原因；保留本机未发送草稿的只读内容及复制方式。成功回答的现有呈现保持不变。
5. 为“恢复后旧问题失效”“未发送草稿保留”“过期时正在编辑/提交”“仍在等待的恢复问题”增加 Storybook 故事和断言。截图验收以故事为准，归档到 `tmp/<实施日期>-stale-question-after-resume/`。
6. 运行相关 Server/Web 测试及类型检查；涉及会话逻辑按验收文档使用隔离 stack 做真实走查，验证正常提问、恢复和旧请求失效，不拿用户当前看板会话做实验。
7. 同步 Server API 和必要的假 Server 数据，更新 known issues，写 session 总结，按模块提交自己的文件。清理本次创建的测试环境与浏览器，不停用户现有 dev/live。

## 验收标准

- [x] 会话已越过旧 detached 提问继续时，旧问题变为只读，不再显示“等你回答”，不能提交。
- [x] 未成功提交不标记“已回答”，已有草稿可以查看与复制且清楚标为未发送。
- [x] 直接调用旧请求回答 API 也无法发送过时答案；推送、重放、读取与漏推送后的 409 刷新由测试覆盖。
- [x] 正常等待、非阻塞提问、带答案恢复、送达未知与 Plan 审阅由离线回归覆盖。
- [x] 当前已存在的陈旧请求有安全可验证的幂等修复路径：按持久化进程边界与已送达继续输入，在读取或回答前修正。
- [x] Server 650 项、Web 684 项通过；两模块类型检查通过。Storybook 手机/桌面、浅/深色和复制成功/拒绝验收通过。
- [ ] 真实 Agent 浏览器走查及 Claude e2e：按用户要求暂停，等待用户重新允许后补验，见 `kb/next-up.md`。

## 实施结果

失效采用 `cancelled + closedReason=continued`，仍保留 submission，不伪造 answer。发送前记录旧问题集合，确认受理或恢复后的新工作证据才关闭；并发答案/独立继续互斥。原生答案与消息答案都保留送达未知证据并拒绝重发，Server 重启也不会丢失原生发送中状态。Plan 沿用独立的审阅规则。

截图和测试日志：`tmp/2026-10-09-stale-question-after-resume/`。实现、限制和验收详情见 会话总结（私有归档 2026-10-09-stale-question-after-resume.md）。

## 范围之外

Codex JSONL 分帧已另行修复。本计划不做自动重试策略、Dispatcher 协议退出恢复、看板功能或整个时间线重设计。
