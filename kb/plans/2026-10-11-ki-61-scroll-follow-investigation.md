---
created: 2026-10-11
tags: [plan, ki-61, web, scrolling, investigation]
---

# KI-61：先补滚动失败的复现证据，再决定修复

## 任务与结论

维持「处理 · 常规」，执行内容先限于调查。已有 48 个有效 Chromium 组合在原滚动实现上通过，不能预先决定删 smooth 或增加程序滚动锁，也不能关闭问题。分析基线 master `d8032ea67861362d9c8a57a61a29a14fc43ff077`；本轮读代码与既有报告，没有重新运行浏览器。

执行前读根/Web AGENTS.md、server-api、storybook、DESIGN、acceptance、stack 和 agent-browser skill。使用当前分支，不派生 agent、不用 worktree、不 push/merge，保护 todo；不操作 live、用户数据或历史暂停的其他验收。协调者另派独立验收者。只有调查确立失败故事后才授权本项产品修复。

## 证据、影响与推测

- 既有观测：2026-09-30 执行 Plan 后，Claude 约 1300px 总结紧跟回合结束，停在距末尾 39px，结束标志被操作区遮住。证据 `tmp/2026-09-30-plan-review/w2/dev-trial/16-execution-end.png`；本轮没有重演该会话。
- 当前代码：`apps/web/src/features/timeline/Register.tsx` 的 lastId/working effect 平滑滚到 restTop；useResting 的 scroll 事件在离 question/end 都至少 160px 时清 resting。**可能**把程序滚动中间位置当作离开末尾，但尚未建立触发顺序。
- 同一 hook 的 ResizeObserver 观察 document.body，resting=end 时直接滚 endTop，可能抵消上述时序；首次加载也有 layoutEffect。只读 smooth 那一行不足以判定根因。`resting.ts` 还会优先定位待回答 question；历史分页和展开旧规划阶段有自己的保位/离开末尾逻辑。
- 已有 `IssuePage.stories.tsx` 的 LongReplyFollowedByEnd、LongReplyWhileReading 在原实现通过；第一项覆盖忙→空闲及结束标志，第二项覆盖用户主动上滑不抢位置。它们是回归保障，不能当作修复红测。
- 既有独立报告 `tmp/2026-10-10-non-claude-issues/acceptance/ki61-complete-audit.json`：390×844@1 / 1280×960@1，Markdown 热/首 import 延迟900ms，起始距末尾0/100/650px，条目间隔0/16/50/100ms，共48个唯一有效组合；failures=[]，readingMaxDrift=0，followMaxRemaining=0，结束标志最小净空8.53125px。先前冷加载100px样本实际0px已剔除，不能重复算覆盖；busy=true的中途净空也不能替代 busy=false 的终态。
- 缺口：原 Claude 正文与执行 Plan 的多会话布局、真实移动 Safari、键盘/visualViewport/safe-area、迟到字体或内容尺寸、用户在程序跟随途中操作。Chromium 手机视口不是 iPhone Safari。本轮没有证据证明以上任何一项必然失败。

## 修改范围与调查次序

1. 先查看原截图与能安全读取的已归档正文；不足以恢复时写明缺口，不去读 live 数据或用户原生会话。用 Storybook 构造 Claude 执行会话、折叠的规划历史、长正文和 turn_end；显式推送 session.updated busy=false。
2. 在 `tmp/2026-10-11-ki-61-investigation/` 写可复用测量脚本，再执行。记录每个样本实际 initial/stable remaining、scrollY、endTop、questionTop、正文/操作区矩形、last item、busy、scroll/resize/ResizeObserver时间和用户操作；调试状态只临时用于本轮测试，不交付产品日志。证明原始“程序滚动清 resting”需要状态和事件顺序证据，不能用最终截图推断。
3. 不重复整个旧48矩阵。先测少量新增边界：原Claude布局、末尾跟随时迟到布局增长、smooth途中真实wheel/touch或键盘、操作区高度/视口变化。先区分“应跟随”和“用户正在阅读”；650px远离末尾不应自动拉回。实机 Safari 可用时独立验证；没有该资源则记 blocked，不无限等待。
4. 调查预算建议两轮、合计90分钟。每轮结束记录新增证据；无有效失败则停止，交付未复现报告及仍缺条件，保留 KI。时间预算只是控制调查成本，不构成通过判据。
5. 捕获失败后，把**同一输入、时序、前置位置**写入 IssuePage 或 Register 故事及几何断言，保存原实现红测。若仅真实 Safari 重现，提供独立可执行脚本和重复证据，说明 Chromium 故事为何不能作为其红测。
6. 再选最小修复：证实 smooth 中断才评估即时跟随；若必须区分用户输入/程序滚动，用明确状态及真实用户操作退出，不用固定时长锁。若根因是视口或操作区尺寸，修对应定位逻辑。不能先全面改 scroll hook 或升级渲染框架。新增状态须有故事；预计范围仅 `Register.tsx`、`resting.ts`、对应 stories/故事工具，必要的 Markdown 尺寸分支需证据。

## 修复后的行为判据

| 前置与事件 | 必须保持 |
|---|---|
| 已稳定在末尾或100px内，长回复→紧邻turn_end→busy=false | 稳定后 remaining≤2px，结束标志 bottom≤操作区 top |
| 主动上滑，距末尾650px或明确离开 resting | 新内容与结束不抢位置；无自身布局变化时漂移≤2px |
| smooth过程中主动阅读 | 用户意图能终止跟随，下一条不强行拉回 |
| 待回答 question、展开旧规划/历史、加载更早记录 | 既有定位与锚点保留，不统一改成总滚末尾 |
| 正文迟到增长、忙→空闲操作区变化 | 跟随者保持末尾；阅读者不被跟随逻辑拉回，尺寸变化另作锚点测量 |

非复现故事本来为绿要明确标注。修复后 Web 定向故事、完整 `mise exec -- pnpm test` 与 `mise exec -- pnpm typecheck`；无产品改动时不用为纯报告跑全部测试。按 Web 模块提交，tmp 不进仓库。

## 独立验收 brief

归档 `tmp/2026-10-11-ki-61-acceptance/`；唯一 browser `ki61-acceptance`。先核提交、红测、脚本、每个样本前置条件与失败原因；验收者不修产品代码。实机前运行 agent-inspect-session.sh，遵守超过30%时 Herdr 同Agent新tab规则。

- 从 Storybook index 取得对应 URL。在 apps/web 用 `mise exec -- pnpm exec vitest run --project stories -t 'LongReply|<新增导出名>'`，替换占位并确认非零测试；然后完整包检查。
- 独立重复失败输入，手机390×844和桌面1280×960浅深色，保存截图、DOM snapshot、帧/几何日志并实际看图；终态必须包含 busy=false 和结束标志。将 old48 与本轮新样本分开列，实际前置位置不符的记 invalid 重做，不算 pass。
- 同时确认跟随与主动阅读、question、历史分页、规划阶段展开。Safari专属失败只有同引擎复测才能通过；纯Chromium成功只能说明该范围。
- 若产生产品修复，按acceptance的Web数据/逻辑行在独立stack走受影响步骤：登录1、长内容/时间线相关4–8和11，影响执行Plan多会话则加15；实际改到重启显示另加9、10、16–18。在brief逐项注明选择依据。先读e2e/acceptance/stack；离线故事已覆盖的变体无需反复生成长文，同一提交有效走查可复用。额度失败保留真实必做缺口，overall partial/blocked。纯调查无产品改动不要求生成真实长回复。
- 截图和报告归档后关闭本轮 browser/Storybook/stack，按归属 mac-dev-cleanup，不停用户 dev/live。

**停止与结项**：无复现＝investigation未复现，缺Safari＝该范围blocked，都不能关闭KI；复现后不能证明因果则停在红测，不套猜测修复。只有原失败条件独立复测通过且阅读回归通过，协调者才安排关闭。若只是补测试/报告，提交说明明确“调查”，不写“修复滚动”。

相关：[协调任务](2026-10-11-ui-performance-coordination.md)、[综合结论](../notes/2026-10-11-ui-performance-analysis.md)。
