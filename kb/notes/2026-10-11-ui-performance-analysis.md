---
created: 2026-10-11
tags: [analysis, known-issues, ui, performance, coordination]
---

# 界面与性能六项：分析结论与执行交接

## 结论与交付边界

分析阶段完成：六项逐一核对当前源码及已有证据，产出六份独立计划。本分析阶段没有实现、运行产品测试/浏览器/真实Agent、改变问题分类，也没有操作live或用户数据。计划中的用例和验收在本阶段均为后续工作，不能当作当时已通过结果。基线为master `d8032ea67861362d9c8a57a61a29a14fc43ff077`。

本分析阶段的职责限于分析和制定计划、不等确认；用户整轮授权还包含后续实现、独立验收与文档收尾，不能将本阶段范围写成用户只授权分析。当前checkout串行、不派生agent。协调者补充要求收敛核对，让执行tab尽快开始，本阶段据此停止扩展调研。使用kb skill维护本轮七份文档，react-spa skill复核数据缓存和表单边界；本阶段不修改known-issues、next-up、todo或其他计划。后续结果见协调总结（私有归档 2026-10-11-ui-performance-coordination.md）。

## 逐项判断

| 项目与计划 | 已确立的证据 | 执行范围与分类建议 |
|---|---|---|
| [KI-06 Claude失败历史](../plans/2026-10-11-ki-06-claude-failure-history.md) | Claude endedItem只写detail优先errorText；恢复会清当前错误。Codex已保存两字段，Web消费者已支持 | 可明确修复：补Claude新条目字段，沿用兼容展示；不回填旧历史。维持处理常规 |
| [KI-40 Server等待摘要](../plans/2026-10-11-ki-40-server-waiting-summary.md) | busy IssueSummary仍读取/订阅timeline；共享一条SSE，订阅变化会重连；请求变化不一定改变busy | 可明确修复：HTTP/SSE投影摘要，覆盖请求变化推送，列表/看板去掉timeline订阅。维持处理常规，无需等M2 |
| [KI-61 滚动调查](../plans/2026-10-11-ki-61-scroll-follow-investigation.md) | 原Claude截图记录39px遮挡；旧独立Chromium48组合原代码通过，没有修滚动 | 先有限调查原布局/未覆盖引擎，再失败故事与局部修复；维持处理常规但设复现门槛，不盲改smooth |
| [KI-46 延迟调查](../plans/2026-10-11-ki-46-latency-investigation.md) | 原两次25秒延迟缺同期trace；后续测量未复现，当前有共享SSE和45秒自愈 | 维持暂缓；KI-40后分段取证，没有根因不交猜测补丁 |
| [KI-50 项目设备选择](../plans/2026-10-11-ki-50-project-device-selection.md) | Server多登记设备必须deviceId，Web从不发送，假Server固定第一台 | 建议暂缓→处理常规：补Web选择/假Server契约及双设备路由测试，无需新协议或第二台物理Mac |
| [KI-52 提交依赖候选](../plans/2026-10-11-ki-52-submitting-dependencies.md) | HTTP等启动，Issue已先推送；新建表单只排除draft ID，候选持续更新；历史两轮观测 | 建议暂缓→处理常规：提交受理时拍候选快照，pending禁修改/防重入，失败恢复实时列表；只改Web |

## 建议协调者的执行顺序

**KI-52 → KI-06 → KI-40 → KI-50 → KI-61（调查门槛）→ KI-46（调查门槛）。**

先KI-52可最快交付一个局部、确定、可离线复现的UI修复；KI-06补最小持久化缺口；KI-40是主要跨模块工作，随后KI-50补确定但当前单设备用户尚未遇到的阻断。最后处理证据不足的两项，避免先耗尽执行时间。只有KI-46建议以KI-40之后的版本作为主调查条件，其余没有硬代码依赖。KI-61不因48组未复现而跳过交付，但执行成果可以是有限调查报告，无需强行产生补丁。

一个会写checkout的tab完成、提交后再派下一个；独立验收也串行使用该checkout。真实Claude额度阻塞某项时，停止该项真实步骤并保留blocked，继续下一项独立离线实现；不要让六项都等额度。后续补真实验收时核当前提交，受后续改动影响的范围重新验证，未受影响的同版本有效证据可按acceptance复用。分析本身不创建这些tab，也不负责实现。

## 跨模块契约与禁止扩展

- **KI-06**：Server新Claude session_ended保存errorMessage/errorDetail，保留errorText。Web优先条目自身字段，旧数据只兼容读取。JSON类型已支持，不改表结构、协议、Dispatcher或生成不存在的原因。
- **KI-40**：建议Session `waitingForUser: 'question' | 'plan' | 'other' | null`，覆盖GET与未订阅timeline的session.updated。pending状态改变而busy不变也必须推送；ingest修改前后摘要要真正分别取样，非ingest请求状态入口同样覆盖。列表批量读取必要请求，不能换成逐条加载完整历史。字段是HTTP/SSE业务投影，不让Dispatcher判断；摘要不赋予回答权限，unknown送达不自动重发，detached有效期沿用既有证据。先Server契约后Web消费，兼容旧字段不回退到列表订阅。
- **KI-50**：deviceId已有API能力，多台登记包括离线设备必须明确选择；单台发送唯一ID，不能按在线状态悄悄切目标。假Server必须校验并保存选中ID，Server测试验证命令只到目标设备。没有Claude不妨碍项目验证。
- **KI-52**：快照只固定当前提交期间的表单候选/请求，不冻结全局缓存，不改变Server先推送后HTTP的合法顺序。普通fake delay在work前等待，需显式制造目标竞态。
- **KI-61/46**：新增条件和测量先于修复。限定Web局部范围；若取证要求改变Server/Dispatcher/协议，向协调者提供新证据再扩范围，不顺带部署升级、默认HTTP/2、改重试策略或全面重写数据层。

Server、Web、e2e分别提交；契约文档随相应模块提交。若确需根配置或协议则单独提交并说明原因；当前六项均没有已确定的此类需求。不运行格式化/style lint、不创建worktree、不push/merge。

## 证据边界

1. **确定代码缺口不等于本轮运行复现**：KI-06/40/50/52基于源码，KI-52还有历史文本/截图记录。本轮没有新增红测或性能测量，执行者必须先建立对应失败用例。
2. **KI-61的48组是历史Chromium覆盖**：本轮读取complete-audit.json，48唯一有效、failures=[]、busy=false终态，最大reading漂移0、remaining0、最小净空8.53125px。旧无效100px样本不计入；不覆盖真实Safari、键盘/安全区及原Claude布局，也不证明原事故已消失。
3. **KI-46历史正常值不能排除偶发故障**：本轮读取timing.txt，71推送里51有Server时间，最慢15ms；快切后67请求最慢5ms、blocked=0。三次约2.5秒启动等待不是25秒排队。墙上时钟差只在当次本机条件可用；旧HTTP/1.1占6连接没有占用者证据，HTTP/2不能代替根因。
4. **性能收益先限定可测范围**：KI-40能减少列表items HTTP、订阅变化和无用补齐；总延迟/CPU收益需合成数据或profile，不承诺解决KI-46。批量摘要SQL成本需要检查，不以“少了请求”掩盖全历史扫描。
5. **假Server、真实Server/FakeDispatcher、真实Agent和页面各有边界**：前者证明UI和控制顺序，中者证明入库/路由，后两者证明实际进程及可见行为。Codex成功不能替代Claude；人工故障注入不能声称复现原自然故障；同Mac双Dispatcher不是跨机器文件系统验证。

## 验收资源与交接规则

每份计划已有独立brief、测试先行、判定和停止条件。执行者交提交、红绿日志、范围；协调者派独立验收者，验收者不修产品代码、不自行关闭KI。报告分别列pass/fail/blocked；“未复现”是调查结果，不能写“已修复”。

- 每项独立 `tmp/2026-10-11-ki-XX-acceptance/`、命名browser和stack state；归档截图/snapshot/原生证据，实际查看图片。本轮没启动这些资源，没有清理其他会话的理由。
- 实机前agent-inspect-session.sh，超过30%按仓库Herdr同Agent新tab要求；浏览器读agent-browser技能。复用tmp脚本先复制到本轮目录、读并参数化，不运行旧环境脚本。
- 产品变更验收前根test/typecheck。KI-06、KI-40属于Server会话逻辑，真实e2e和全部走查1–18仍必做；KI-52按Web逻辑走1、3；KI-50走1–2及双设备项目验证，不需要Agent任务。KI-61/46若产生产品修复按实际改动选acceptance受影响步骤。调查无产品改动不跑无关真实回合。
- 当前next-up记录Claude额度曾耗尽，历史提示北京时间2026-10-12 06:00重置；这只是旧记录，不是当前额度断言。需要时先最小回合检查；失败即停止依赖真实Claude的步骤，不循环重跑、不恢复历史其他暂停事项。必做缺口则overall partial/blocked，保持问题开放。
- 归档后只关闭本轮browser/Storybook/stack/临时代理，核归属再mac-dev-cleanup；不动用户常驻dev/live，不读 `.live/`。故障注入始终限定本轮进程并确保恢复。

## 仍需产品判断的事项

当前没有阻塞执行tab启动的产品问题。KI-50采用“多登记设备必须明确选择、离线可见但不可提交”；KI-40区分回答/审阅/其他处理，启动/中断/错误主状态优先。均为本次建议默认值，不新增记住默认设备或M2收件箱。如协调者认为应改变，可在相应实现开始前调整计划；无需本分析再向用户询问。

KI-50/52分类调整、六项最终关闭交给独立验收后的收尾任务；KI-61真实Safari资源以及KI-46HTTP/2对照资源缺失则记录blocked，不据此要求采购或改生产。分析提交只含本轮七份新增文档，保护用户todo原有修改。
