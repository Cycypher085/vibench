---
created: 2026-10-11
tags:
  - acceptance
  - reliability
---

# KI-18 修复后的独立定向复验

你是独立 Astra 复验者，当前 `/Users/alice/Code/vibench` master。实现者暂停全部修改，仅只读协调。完整任务与原验收边界见 `2026-10-11-non-claude-reliability-acceptance.md`；这次只做以下补验，禁止重跑真实 Agent。原独立报告 `tmp/2026-10-11-non-claude-reliability/acceptance/report.md` 已证明 KI-28、真实 Web 重连和 Codex shutdown；无需重复。

## 待复验

提交 `3a3aaad` 修复了验收发现的旧推送分页缺口：范围外条目按 ID/updatedAt 暂存，不插入已加载时间线；首次或向上读到该页才合并，等时间推送优先，forget 释放。对应测试先 2 failed / 53 passed，修复后通过。还补了旧请求 reject 后再次 ready 的回归，以及新故事的 observedModel/lastSeq fixture 和模型一致断言（先失败后通过）。日志在归档根目录 `ki18-boundary-{red,green}.log`、`ki18-fixture-{red,green}.log`、`ki18-final-types.log`。最终完整 Web 测试 `web-tests-complete.log` 为 16 files / 703 tests 通过，不要再跑全量。

1. 只读审查实现，运行逻辑定向测试或在你自己的 tmp 目录适配原 `risk-review.ts`，确认缓存 9951–10000 收到 id1 更新后仍保留 before=9951 与 hasOlder、重连一页；日后翻到 id1 保留最新值，已加载更新正常。原 risk 脚本是缺陷复现打印，没有通过断言，不能把其 exit 0 当产品通过。同时确认 reject 回归覆盖。
2. 使用 agent-browser 技能，从独立 Storybook 重拍 `page-issue--reconnect-interrupt-failure` 的 390×844、1280×900 浅/深四张截图，逐张看图。确认模型一致、不再出现 Claude 观测提示，旧 interrupt.error 与继续工作正文均可见。可适配原 `acceptance/screenshots.mjs`，必须使用你自己的唯一浏览器 session 与新路径。
3. 所有新证据仅写 `tmp/2026-10-11-non-claude-reliability/recheck/`。不修改产品、已跟踪文档或其他证据，不提交。当前 dirty 的 apps/e2e/AGENTS.md、kb/docs/*、kb/known-issues.md 是实现者未提交收尾；kb/todo.md 是用户改动，全都保留。
4. 之前 Storybook 14610 已清理。先核对端口无监听，再自行启动 `mise exec -- pnpm --dir apps/web storybook -p 14610`；用完仅停自己的进程。浏览器 close 并按项目 cleanup 规则释放。禁止读取 .live、动 dev/用户 stack、启动真实 Claude/Codex、创建其他 agent。
5. 写 recheck/report.md，列出截图查看结果、回归证据、失败/范围、清理证明，然后明确交回写权限。普通选择自主进行，真阻塞才报告。实现者接回后完成文档与最终提交。

开始遵守项目 AGENTS、apps/web/AGENTS、kb/docs/storybook.md、acceptance.md；实机前运行 agent-inspect-session.sh。本任务是上轮高上下文验收后的新独立 tab，不需要重读其他模块的大量文档。
