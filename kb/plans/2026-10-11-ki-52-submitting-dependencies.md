---
created: 2026-10-11
tags: [plan, ki-52, web, forms, regression]
---

# KI-52：提交期间固定依赖候选，避免新Issue出现在自身表单

## 任务与结论

建议协调者把「暂缓」改为「处理 · 常规」，本轮不改known-issues。修复范围小、既有两轮稳定观测、可纯Storybook验证，不必等待依赖调度功能。基线master `d8032ea67861362d9c8a57a61a29a14fc43ff077`；本轮只有静态分析和历史文本取证，没有新浏览器复现。

执行前读根/Web AGENTS、server-api、storybook、DESIGN，使用react-spa与agent-browser技能；真实走查另读acceptance/stack/e2e AGENTS。当前分支串行，不派生agent、不建worktree、不push/merge，保护todo，不操作live或用户数据。协调者另派独立验收者。

## 根因证据与影响

- `apps/web/src/pages/IssueFormPage.tsx` 的others始终由useIssues即时计算，只排除draft?.id；新建时draft为空，没有刚创建的ID可排除。save.isPending只禁提交按钮，没有固定候选，也未禁依赖Checkbox，submit函数本身未检查pending。
- Server `src/http/app.ts:127` 先createDraft，再等待startIssue完成才返回HTTP。`domain/sessions/launch.ts` 的prepareStart已把Issue标记进行中并产生issue.updated；会话service在等待命令结果前发布事件。因此新Issue可能先经SSE进入缓存，HTTP尚未结束，原表单还挂载着。Server的此顺序合法，不应为避免闪现而延迟所有推送。
- 旧记录 `tmp/2026-09-29-acceptance-doc/round-1/bursts/b5/s5-01-104009.txt` 已出现“提交中…”与自身“跑一条命令 进行中”，round-1/round-2截图均记录相同现象。没有证据证明自身依赖被选中或持久化，不把显示问题夸大成数据损坏。
- 当前fake-server.answer先等待delayMs再执行work并resolve，普通delay不会稳定制造“创建推送先到、HTTP仍pending”；hang则不执行work。必须显式控制两事件先后，不能只加3秒等待宣称红测有效。

## 建议修复与范围

在**一次有效提交被受理的同步边界**拍下候选快照；pending期间用该快照渲染，依赖Checkbox禁用，不接受新选择。快照保存用于展示的ID/标题/状态，不持有会被外部修改的对象引用。全局Issue缓存继续正常接收SSE，其他页面照常更新。

提交成功按现规则导航；失败退出pending、恢复实时候选，保留用户输入和已选dependsOn，提示错误。编辑草稿始终排除自己；创建后startError返回草稿时按现路径进入编辑页，草稿ID可正常排除。submit增加pending防重入；如两个同步submit仍可进入，用最小同步守卫确保只受理一次，写行为测试证明，不用固定sleep。

不改Server推送顺序、不拆创建/启动HTTP、不引入客户端Issue ID或全局缓存冻结、不删除合法依赖，也不扩展到整表单编辑锁。提交的依赖数组与原有prompt原文语义不变；请求payload必须是提交受理时快照，不能受之后用户输入或推送影响。

预计只改Web `IssueFormPage.tsx`、`IssueFormPage.stories.tsx`、最小故事fixture/helper；若需要fake-server支持延迟resolve，仅增加明确测试用的控制点，不重构通用mock框架。不改Server/Dispatcher/协议/根配置。

## 测试先行与实施次序

1. 写确定性的红故事：填表→有效创建并启动→HTTP未resolve→推送刚创建的Issue→断言原表单依赖区没有它、按钮仍pending。可用hang+server.quietly修改world后push模拟pending阶段，再用局部可释放promise测试成功/失败；详细注明人工事件顺序。需验证真正触发了mutation及SSE缓存变更，不以“挂起但没有新Issue”算复现。
2. 增加已有候选故事：提交前A/B及选中A；pending期间push自身C、改变A标题/状态、增加D，候选和选中态保持提交前快照，Checkbox disabled。检查提交body的dependsOn与原始标题/描述/标准，不仅检查视觉。
3. 增加HTTP失败故事：pending结束后实时候选恢复，输入和已选A仍在，可修改/重试；成功导航到新Issue，startError草稿导航后自己不可选。编辑草稿、存草稿、无候选、无效提交未冻结、重复提交只发一次都覆盖。
4. 再实现快照与pending守卫。快照可保存在本地表单状态/ref，但不要在effect里等待save.isPending才复制——SSE可能已到达。正常未提交时others继续即时更新。
5. 定向新增故事、Web完整 `mise exec -- pnpm test` / `mise exec -- pnpm typecheck`；实机前根目录test/typecheck。保存红绿日志，按Web提交，不带tmp/todo。按acceptance的Web数据/逻辑行走受影响的登录、创建/草稿/启动步骤1、3，再交独立验收，不自行关闭KI。

## 独立验收 brief

归档 `tmp/2026-10-11-ki-52-acceptance/`，唯一browser `ki52-acceptance`。记录提交、红测和git status，验收者不改代码。实机前运行agent-inspect-session.sh，按超过30%时Herdr同Agent新tab规则。

- Web定向 `mise exec -- pnpm exec vitest run --project stories -t '<新增导出名>|Submitting|CreateAndStart'`，替换占位、确认非零且含本轮用例，再完整test/typecheck。核对promise尚未完成、推送确实发生、全局缓存确实新增Issue三项前置证据。
- Storybook手机390×844/桌面1280×960浅深色：无候选pending不能冒出依赖区；已有候选pending不增加自身/别人的新条目，不更换旧标题/状态；选中依赖仍在但不可改。保存pending/失败恢复/成功导航截图、snapshot、请求体/计数并查看图片。
- 明确测试重复提交（包含键盘或连续form submit），错误后重新提交只追加一次请求；推送不会改本次请求内容。编辑草稿和startError返回草稿都排除自身；初始实时列表依然更新，其他观察者不被冻结。
- 此项纯Web，受控故事精确覆盖先推送后HTTP的故障条件。仍按acceptance执行受影响步骤1、3的隔离stack真实走查，先最小回合检查额度；不为了故事已覆盖的每个延迟变体反复初始化Agent。同一提交有效结果可复用。额度不足记录必做真实缺口，overall partial/blocked，不否定已通过的UI测试，也不以未跑真实流程冒充运行过。
- 归档后关本轮browser/Storybook/可选stack，按归属mac-dev-cleanup，不停用户dev/live。

**判定与停止**：原事件顺序红测转绿，快照/失败恢复/编辑/导航/原文与重复提交均独立通过，可建议关闭。若故事只延迟work、没做到先推送后HTTP，停止修复判断先纠正fixture；无法复现但源码已经有正确快照时，验证已有修复并停止重复改动。只有测试基础设施通过不足以结项，需核实际页面行为。

相关：[协调任务](2026-10-11-ui-performance-coordination.md)、[综合结论](../notes/2026-10-11-ui-performance-analysis.md)。
