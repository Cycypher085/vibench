---
created: 2026-10-11
tags: [plan, ki-46, web, performance, investigation]
---

# KI-46：分段取证偶发25秒延迟，不凭连接数猜测修复

## 任务与结论

维持「暂缓」，可执行有限调查，尚无可确定的产品修复。推荐先完成 KI-40 再测，但保存改动前能取得的网络基线；请求减少不是 KI-46 已修复的证据。基线 master `d8032ea67861362d9c8a57a61a29a14fc43ff077`，本轮未启动浏览器、运行Agent或作新性能测量。

执行前读根/Web AGENTS.md、server-api、storybook、DESIGN、acceptance、stack；涉及 Server 取证读 Server AGENTS，真实流程读 e2e AGENTS。使用 agent-browser、react-spa skill；不派生 agent、不用 worktree、不 push/merge，保护 todo。严禁操作 live、读 `.live/` 或用户数据；只写本轮隔离调查资料。协调者另派独立验收者。

## 确定事实与未证实假设

- 原反馈：2026-09-28 快速切页后两次预览/等待指示迟到超过25秒，最终自行恢复；没有同期卡住请求的网络证据。之后7个Issue切换未复现。
- 本轮直接读取旧 `tmp/2026-09-29-m1-walkthrough/logs/2026-09-28T16-35-48-211Z/timing.txt`：71条推送中51条有Server时间，browser arrival减updatedAt最慢15ms；快速切页后67个API最慢5ms、blocked=0，打开13条推送连接。创建/启动/恢复分别有2.520/2.446/2.711秒等待且blocked=0，属于启动等待，不是25秒网络排队。该历史日志只代表当次、当时版本和本机时钟条件。
- 当前 `lib/stream.ts` 为全部timeline共用一条EventSource，microtask合并订阅变化重连，并拒绝旧source回调；重试5000ms，无消息阈值45000ms，Server每15000ms ping。`app/queries.ts` 等ready的兜底2500ms。上述数字均不能直接解释原25秒。
- `PromptPreview` 的防抖300ms、keepPreviousData，QueryClient默认staleTime10000ms及有限重试。`lib/api/client.ts` 目前读取未接AbortSignal，queries也未传signal；切页不会自动撤销已发GET。这是可能的积压来源，未观察到它导致25秒，不授权先把全部请求层重写。
- KI-40 的列表订阅会增加items请求与重连补齐，值得先减负；不能倒推它是原根因。SSE断线未被发现、HTTP/1.1队列、Vite资源加载、Query调度、渲染/缓存顺序都是候选，暂无排他证据。
- 旧“同源6连接”推测没有找出占用者；HTTP/2可改变连接排队条件，但不是所有延迟的保证。应记录实际协商协议、origin、请求类型，不根据部署名称推断。

## 调查范围、次序与停止条件

1. 在 `tmp/2026-10-11-ki-46-investigation/` 写并复用采集脚本，区分本轮提交、运行时、浏览器版本、Vite/生产构建、实际HTTP协议、网络/前后台状态、页面路由和订阅ID。同步采集浏览器网络瀑布/资源timing、SSE ready/ping/event、Query缓存变化、页面可见时间；如需Server请求起止日志只在隔离测试启动配置加，不改生产日志。
2. 预览分段：输入→防抖触发→queryFn开始→网络queue/connect/TTFB/download→Server收到/返回→缓存写入→DOM可见。SSE分段：Server发事件→连接收到→sync合并→DOM可见；另记打开到ready、重连、ping。用performance单调时钟量本机阶段，跨机器不直接减两个墙上时钟；无Server观测段写unknown。
3. 先Storybook受控注入：晚HTTP、旧GET晚于新推送、旧source晚回调、离开/返回页面；证明仪器能分辨延迟所在阶段，不把人工25秒当作原问题重现。再隔离stack快速切页/表单预览，建议两轮合计30次导航、60分钟；前后版本用相同输入条件。不要扩大成无上限随机压测或批量运行Agent。
4. 浏览器后台/恢复和本轮网络断开可以单独测。主动静默45秒触发当前自愈符合阈值，不是原事故复现；离线时间、人为限速、Agent正常初始化单独列。证实旧SSE未关闭要列实例与close时间，不能只数历史opened。
5. 若仅Vite出现，使用同一提交的生产Web构建连接隔离Server对照，按照现有配置核对代理/cookie，不能连live。若需比较HTTP/2，用本轮临时代理、端口、配置；没有该条件记缺口，不顺带改部署或引入新基础设施。
6. 没有异常→停止并保留暂缓；有>25秒或明显同类停滞→提供完整分段trace，只有确定落点后才制定局部实现。仅抓到“渲染晚”但网络正常，不能改SSE；仅抓到合法命令等待，不能给创建/恢复自动重试。

采集日志/HAR不要归档登录凭据、cookie或token；需要操作env文件必须envops。当前计划不要求读取任何真实账户配置。脚本与脱敏证据归tmp，调查结论归kb；调查提交不得宣称产品已修复。

## 根因确定后的先行回归与可能修改

以下为条件分支，不是全部必做。必须先用真实发现的事件顺序写失败测试，再改代码：

| 已取得证据 | 先写的行为用例与局部范围 |
|---|---|
| 无观察者GET积压并挡住活跃读取 | queries/client接signal；导航取消无观察者读，其他活跃观察者不受损；取消不显示错误、不撤销写操作 |
| 旧连接/ready回调影响新连接 | stream/sync测试实例切换与代次，旧回调不污染新ready；重连补齐仍完整 |
| 推送到达但缓存被旧GET覆盖 | sync合并测试updatedAt/seq单调、旧GET不回退；不通过禁用所有refetch绕过 |
| 防抖或query错误造成预览不更新 | IssueForm故事模拟实际输入顺序，最终预览对应最新描述/标准，旧响应不能冒充最新 |
| 主线程渲染堵塞 | 保存profile和最小故事；针对堵塞组件优化，并比较同条件UI可见时间 |

不因猜测缩短45秒阈值、加固定sleep、自动重发创建/消息/回答或升级全部数据层。Server/协议/Dispatcher只在新证据要求时交回协调者确认范围；此计划主要授权Web局部修复。改UI状态要补故事，Web test/typecheck完整通过；涉及Server会话逻辑则按其额外真实验收规则。按模块分别提交，不提交tmp/todo。

## 独立验收 brief

证据 `tmp/2026-10-11-ki-46-acceptance/`，唯一browser `ki46-acceptance`，独立stack state。实机前context检查及Herdr规则；验收者先核提交、原失败trace与红测，不修产品代码。

- 有修复：在相同引擎、协议、构建和输入条件下重复原trace至少两次，逐段比较原堵塞处与新表现；再跑相关行为/故事和Web完整 `mise exec -- pnpm test`、`mise exec -- pnpm typecheck`。不能只有平均耗时，记录最大值及样本分布、异常样本。
- 无修复：独立检查仪器、两轮样本与缺失阶段；结论只能“本轮未复现”，不是pass/关闭。资源缺失或Claude额度失败用blocked；离线网络注入与真实自然故障分开。
- 若需要真实提问指示，对最小隔离Claude/Codex各取Server事件、SSE和DOM证据；原生Agent尚未提问的等待不算Web延迟。先最小回合查额度，不循环调用。其余页面/预览样本不必运行真实Agent。
- 将预览/连接状态截图与snapshot归档并查看图片；保存trace、复现步骤、删掉敏感字段后的日志，注明时钟误差。停止本轮stack/浏览器/临时代理及Storybook，按归属mac-dev-cleanup；不停止用户dev/live。

**判定**：根因未确立、没有原失败条件、缺对应引擎或只证明KI-40请求减少，均保留KI-46。原失败段独立通过、相关取消/同步/断线回归通过且必做验收齐全，才提交关闭建议。调查超预算先汇报证据边界，不以猜测补丁交差。

相关：[KI-40](2026-10-11-ki-40-server-waiting-summary.md)、[协调任务](2026-10-11-ui-performance-coordination.md)、[综合结论](../notes/2026-10-11-ui-performance-analysis.md)。
