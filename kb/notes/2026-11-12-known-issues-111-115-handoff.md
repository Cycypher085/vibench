---
created: 2026-11-12
tags:
  - handoff
  - known-issues
  - prompts
  - e2e
  - testing
---

# 交接：处理 KI-111～KI-115

给接手的新会话。这五条是 2026-11-12「发给 Agent 的文字集中到 `@vibench/prompts`」三期工作里发现、登记的，那次是只搬家不改字节的重构，所以一律没修。现象、影响、证据和处理方向都在 `kb/known-issues.md` 各条目里，这里不重复，只写条目之外要知道的。

## 先读

- `kb/known-issues.md` 的 KI-111～KI-115。
- `packages/prompts/AGENTS.md`：发给 Agent 的文字现在都在这个包里，入口 `src/index.ts`，按会话的拼装在 `src/sessions/`，零件在 `src/blocks/`。
- 根 `AGENTS.md`「测试」：修 bug 先写复现；修偶发失败靠确定性复现，不靠连跑。

## 五条怎么分

| 条目 | 性质 | 改哪里 | 会不会动逐字快照 |
|---|---|---|---|
| KI-111 Reporter 报不出「没有命令行」 | 产品 bug，用户可见 | `apps/server/src/domain/reporter.ts`（判 `file_not_found` 的那一行，两处） | 加一格新快照（「文件不存在」），已有的不变 |
| KI-112 子设备说明写 `current branch is null` | Agent 收到的文字有误，少见 | `packages/prompts/src/blocks/sub-device.ts`（`The master's current branch is ${JSON.stringify(c.currentBranch)}` 那行） | 会：这是有意改措辞，相关快照要 `-u` 重录，diff 给用户审 |
| KI-113 `check-transcripts` 对自定义执行模板误报 | e2e 工具 | `apps/e2e/src/transcript-check.ts` 执行会话那一支（调 `executionPrompt` 处） | 不动 |
| KI-114 stack 临时仓库不忽略 `tmp/` | e2e 工具 | `apps/e2e/src/stack.ts` 的 `newRepo` | 不动 |
| KI-115 `device-checks.test.ts` 偶发失败 | 测试本身 | `apps/server/test/device-checks.test.ts`「readiness gates every subdevice requirement…」 | 不动 |

建议顺序：KI-111（最直接，用户可见）→ KI-115（全量测试会反复撞上）→ KI-113、KI-114（下次走查前修好最划算）→ KI-112（要用户审措辞）。五条互不依赖，也可以并行，但 KI-111 和 KI-115 都在 `apps/server`，同一个 checkout 里并行写要先问用户。

## 逐字快照怎么用

快照在 `apps/server/test/fixtures/agent-messages/`（86 个文件），测试在 `apps/server/test/agent-messages/`，在 `apps/server` 里 `pnpm test test/agent-messages` 约 3 秒。

- 新增情形：`cases.ts` 加一行，测试里 `snap(名字, 段落)`，再加 `-u` 录。没列进 `cases.ts` 的、缺文件的都会失败，不会静默写新文件。
- 有意改措辞（KI-112）：改完加 `-u` 重录，提交里快照文件的 diff 就是给用户审的改动；只应出现预期的那几处变化。
- 其余三条（KI-113～115）不该让任何快照变化；变了就是改错了。

## 已定的事（不用再问）

- live #68 的旧回报 `rpt_01M76VZDN75NR8S28ARN61PXFM` 和产物 #5（plan 被当成产物交的那次）不清理（用户 2026-11-12）。
- 命令行 0.14.0 不单独装到本机，跟下一次 live 发布上线（用户 2026-11-12）。
- 改 Agent 收到的文字要守 `kb/docs/agent-messages.md` 的规则；KI-112 改完同一个提交里更新它（如果它描述了这一句）。

## 收尾

每修好一条，同一个提交里删掉 `kb/known-issues.md` 的条目，并在会话总结（私有会话归档）的「已解决的已知问题」里写它是什么、怎么修的。`kb/known-issues.md`「验收与技术验证」节头的计数（现在写着「待用户安排 3 项」）跟着改。

## 相关文档

- [提示词包总 plan](../plans/2026-11-12-agent-prompts-package/index.md)
- 第 2 期录快照的总结（私有归档 2026-11-12-pp-p2-snap.md）：KI-111、KI-112 的发现经过（「交给协调者」第 1、3 条）
- 第 3 期做事总结（私有归档 2026-11-12-pp-p3-assemble.md）
- 第 3 期验收报告 `tmp/2026-11-12-prompts-pkg/pp-p3-accept.md`（未提交）：KI-113、KI-114 的证据（F1、F2）
