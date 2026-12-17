---
created: 2026-11-04
tags:
  - review
  - docs
  - web
---

# kb/docs/web 七份文档的审查

审查 `kb/docs/web/` 的 `data`、`workbench`、`acceptance`、`pages`、`prompts`、`login-and-push`、`hosted` 七份。依据是 kb skill「Project Documentation (kb/docs/)」的写法和 `review-docs.md` 的七个检查项，brief 在 `kb/plans/2026-11-04-web-docs-review.md`。对比的邻居有 `kb/docs/server-api.md`、`kb/docs/storybook.md`、`kb/docs/agent-messages.md`、`apps/web/AGENTS.md`、`apps/web/DESIGN.md` 和 `apps/web/PRODUCT.md`，另外抽查了文档引用的源文件。

文中的原文和行号按 `cd12aaa`（单文件细节搬进代码注释）之后的版本。那次提交已经修好了拆文件时断掉的「见上面 / 见下面」，这里不再报。

## 结论

- **内容是准的，问题出在写法和分法上。** 七份引用的名字都还在代码里（见「名字抽查」），数字也对得上。只有 13 处说法和现状对不上，大多是后来加进来的功能（Code Review 接力、Issue 页重做、Claude 运行方式）没跟上。
- **它们是「改这块代码的人的笔记」，不是讲概念的文档。** 约四成字符在反引号里，一个条目平均 220–640 字，最长的 1118 字。一条里同时塞了规则、组件、hook、query key 和守着它的测试，读者不打开代码就看不懂第一屏。开头都写成「写给要改 X 的人：」，后面跟五到八个问题。
- **和 `apps/web/AGENTS.md`「容易弄错的规则」几乎逐条重复**，共 27 处，下面「共有的问题」里有对照表。AGENTS.md 刚精简完，范围是用户认可的，所以建议文档这一侧让：命令式的规则只留在 AGENTS.md，文档讲行为和原因。
- **分法是按代码区域分的。** `pages.md` 是「Workbench 和 Issue 页以外剩下的页面」，没有一个问题能概括它。同一个概念又散在两到四份里：Agent 配置、启动的结果和打断确认、通知、产物、退出登录。
- **和邻居的重叠主要是邻居越界。** server-api.md、storybook.md、DESIGN.md 里有不少段落在讲 Web 的行为，已经开始漂移，有几处比 web 文档还旧，列在「顺带发现」。

**最重要的三条建议**

1. **先定分法，再改写。** 改写反正要动每一段，顺手换分法几乎不多花工夫：外面指向这七份的只有 `apps/web/AGENTS.md` 的 7 行和一处代码注释。推荐方案 A，七份改成十份，见「分法」。
2. **改写的标准：每条写规则和原因，标识符只出现在文末的「相关代码」里。** AGENTS.md 已有的 27 条不变量，文档里只讲它们带来的行为、不再写命令式的一遍。DESIGN.md 已有的像素、颜色和省略顺序，故事和辅助函数怎么用（storybook.md 的事），都从这七份里删掉。
3. **先修 13 处和现状不符的说法**（每份的说明里有原句）：
   - `hosted.md:44` 写的 180 天，实际是 30 天；`hosted.md:13` 还说业务规则在 `apps/web/AGENTS.md`；
   - `acceptance.md` 有 6 处跟不上代码：自我验收由谁做、设置页漏了 Claude 运行方式、已结束的 Issue 能不能改、交接处的那句话、产物地址不分托管、一个失效的指针；
   - `workbench.md:41` 说 `pending-*` 三个 token「别处不用」，实际别处在用；
   - `pages.md:72` 说配置的写法「只有一处」，实际不止一处；
   - `login-and-push.md:35` 的指针指向不存在的小节；
   - `data.md:30` 列另起会话的情况时漏了接力，举的例子 `handoverNote` 在代码里已经没人用。

## 总览

| 文档 | 现在给谁看 | 回答什么 | 结论 |
|---|---|---|---|
| `data.md` | 改 Web 怎么读写数据的人 | 缓存谁写、时间线怎么合并和数回合、按钮看什么、版本不一致怎么办、草稿怎么交接 | **瘦身**；「会话、按钮和启动的结果」移到 `workbench.md`；「用户写的内容」缩成两句业务规则 |
| `workbench.md` | 改 Workbench、Issue 页、Issue 栏、会话栏、提问和审阅的人 | 两个页面共用什么、各宽度怎么排、显示哪条会话、怎么定位、布局怎么存 | **瘦身**（全组最重）；收下 data.md 的会话操作；标签页通知移出 |
| `acceptance.md` | 改「会话与 Agent」、接力、验收、Code Review、产物显示的人 | 这些在会话列表、卡片、会话栏、待你处理和 Issue 栏里分别怎么显示，何时重读 | **改名为 `follow-ups.md` 并瘦身**；修 6 处不符；选 Agent 的部分并入 `agent-config.md` |
| `pages.md` | 改「Workbench 和 Issue 页以外的页面」的人 | 顶栏、首页、项目、看板、设备、选设备、worktree、Agent 选择、Claude 运行方式 | **拆分**：`home-and-projects.md`、`devices-and-worktrees.md`、`agent-config.md`（新） |
| `prompts.md` | 改提示词页的人 | 页面怎么组织、草稿和保存、预览、附带设置 | **保留并瘦身**；附带设置并入 `agent-config.md` |
| `login-and-push.md` | 改登录、通行密钥、补验、账号页、推送和 service worker 的人 | 登录方式、失败归类、一个 RP 的限制、通知的开启和对账、信封 | **拆分**：`login.md` 和 `notifications.md` |
| `hosted.md` | 改托管 Web 的人 | 构建产物、入口、隧道、连接状态、产物、断开与退出 | **保留并瘦身**；改成以信任模型开头；修 180 天 |

## 七份共有的问题

### 1. 读者和问题

七份的第一句都是「写给要改 X 的人：」，后面跟一串问题，例如 `data.md:12`“写给要改 Web 怎么读写数据的人：缓存由谁写、时间线怎么合并和数回合、按钮按什么判断可用、接口版本不一致时页面怎么办、刷新前草稿怎么交接。”。这样开头，读者就被定成了改代码的人，内容也就跟着写成了「改的时候注意什么」。建议改成「想知道 X 在 Web 上怎么表现、为什么这样的人」，再加一个问题。读者仍然主要是开发者，但这些读者要的是先懂行为，代码会自己去读。

### 2. 细节层级

| 文档 | 字数 | 反引号 | 反引号里的字符占比 | 条目 | 平均每条 | 最长一条 |
|---|---|---|---|---|---|---|
| data | 5229 | 126 | 41% | 19 | 260 | 742 |
| workbench | 13830 | 335 | 42% | 34 | 396 | 1086 |
| acceptance | 5535 | 123 | 40% | 8 | 641 | 1016 |
| pages | 8734 | 193 | 37% | 38 | 222 | 1003 |
| prompts | 4457 | 94 | 47% | 12 | 347 | 681 |
| login-and-push | 7459 | 191 | 45% | 18 | 390 | 980 |
| hosted | 9594 | 218 | 41% | 19 | 477 | 1118 |

（字数按字符数，不算 frontmatter。英文标识符一个字母算一个字符，所以占比偏高，但趋势很清楚。）

几乎每一条都是同一个模式：「**规则**（文件、函数）：规则展开，夹着 hook、query key、错误码、守着它的故事」。改写时，规则和原因留在正文；「由哪个函数算、哪个测试守着」移到文末的「相关代码」，或者移到那个文件的注释里。示例：

> 现在（`workbench.md:26` 开头）：显示哪条会话记在网址参数 `session` 上（`features/workbench/use-issue-frame.ts` 的 `useIssueFrame`，Workbench 的 `IssueDetail` 和桌面的 Issue 页都用它构造 frame，`WorkbenchContext` 的 `sessionId`、`selectSession`、`showSession`），会话列表和 Session 栏读同一个，刷新后不变。选主会话时去掉参数……
>
> 改写后（示意）：会话栏显示哪条会话记在地址上，所以刷新、转发链接之后还是这一条。看主会话时地址里不写它：Issue 另起新会话时（执行 plan、接力、新建），原来在看主会话的人会跟到新的主会话，在看较早会话的人留在原处。换一个 Issue 就回到那个 Issue 的主会话；切换侧栏的 Tab、进出 plan 审阅都保持选中的会话；执行 plan 之后回到新的主会话。

### 3. 和 `apps/web/AGENTS.md` 重复

AGENTS.md 的「容易弄错的规则」就是这七份的摘要，两边几乎逐字相同。kb 的规则是「一条规则只有一个家」：跨模块、不读文档也可能破坏的不变量放在 AGENTS.md；文档讲到相关行为时可以说「有这条约束」，并指过去。

| 规则 | `apps/web/AGENTS.md` | `kb/docs/web/` | 建议 |
|---|---|---|---|
| 缓存只有一个写入口 | `apps/web/AGENTS.md:42`“缓存只经过 `src/lib/sync.ts` 写入” | `kb/docs/web/data.md:16`“缓存只经过 `src/lib/sync.ts` 写入” | 文档讲为什么（三种来源乱序到达），不再写「不要直接写 QueryClient」 |
| 时间线不整体重读 | `apps/web/AGENTS.md:43`“时间线只由推送和显式读取更新” | `kb/docs/web/data.md:17`“时间线的缓存只由推送和显式读取更新” | 同上 |
| 回合规则三处同步 | `apps/web/AGENTS.md:43`“假 Server 的 `listItems` 要一起改” | `kb/docs/web/data.md:22`“Server 的计数和假 Server 都要同步，否则回合号会偏” | 常量清单只留一处；server-api.md:1408 还有第三份 |
| 按钮看会话 | `apps/web/AGENTS.md:44`“按钮是否可用看会话，不看 Issue 的状态” | `kb/docs/web/data.md:27`“按钮是否可用看会话，不看 Issue 的状态” | 文档讲「为什么看会话」（一个 Issue 多条会话、出错但进程还在） |
| 启动的 2xx 也要看 startError | `apps/web/AGENTS.md:44`“返回 2xx 也要看 `startError`” | `kb/docs/web/data.md:28`“启动类接口返回 2xx 也要看 `startError`” | 同上 |
| 等额度不是故障 | `apps/web/AGENTS.md:44`“等待额度（`usage_limited`）不是故障” | `kb/docs/web/data.md:29`“等待额度（`usage_limited`）不是故障” | 同上 |
| 认会话看 source | `apps/web/AGENTS.md:45`“认会话的种类看 `source`” | `kb/docs/web/data.md:30`“要认出是哪一种会话看 `source`” | 同上 |
| 回答状态按会话共享 | `apps/web/AGENTS.md:46`“共用 `lib/mutation-keys.ts` 的 `sessionAnswer` key” | `kb/docs/web/data.md:26`“使用 `src/lib/mutation-keys.ts` 的 `sessionAnswer` key” | 文档只留行为：同一会话一次只能提交一份回答 |
| plan 的状态在版本上 | `apps/web/AGENTS.md:46`“plan 的状态在版本上” | `kb/docs/web/workbench.md:57`“plan 的状态在版本上，不要从时间线条目推断。” | 文档讲 plan、版本、执行会话三者的关系 |
| 能否提交只有一处判断 | `apps/web/AGENTS.md:47`“能否提交只由 `lib/forms.ts` 判断” | `kb/docs/web/data.md:34`“规则写在 `src/lib/forms.ts`，各表单的按钮和快捷键都用它” | 根目录 `AGENTS.md:34` 还有「原样发送」这一条；文档只留业务规则 |
| 不绕过版本闸门 | `apps/web/AGENTS.md:52`“不要绕过 `api` 直接 fetch `/api`” | `kb/docs/web/data.md:41`“不要绕过 `api` 直接 fetch `/api`” | 删文档里的 |
| 不一致时页面不动 | `apps/web/AGENTS.md:52`“不一致时页面不动：查询暂停、保留已读的数据” | `kb/docs/web/data.md:43`“不一致时页面不动” | 文档讲用户看到什么 |
| 新草稿要加「刷新后」故事 | `apps/web/AGENTS.md:53`“在 `全局/版本` 加一个「刷新后」的故事” | `kb/docs/web/data.md:45`“并在 `全局/版本` 加一个「刷新后」的故事” | storybook.md:212 还有第三份；删文档里的 |
| 托管入口不静态引入 runtime | `apps/web/AGENTS.md:57`“`src/hosted/` 不能静态引入会带进 runtime 的模块” | `kb/docs/web/hosted.md:21`“`src/hosted/` 不能静态引入会带进 runtime 的模块” | 文档讲为什么（打开没配对的页面不该发任何请求） |
| runtime 显式启动 | `apps/web/AGENTS.md:58`“`app/runtime.ts` 只创建对象、不碰网络” | `kb/docs/web/hosted.md:30`“`app/runtime.ts` 只创建对象，不碰网络” | 删文档里的 |
| 不信任主机的内容 | `apps/web/AGENTS.md:59`“托管页面不让 `<img>`、`<iframe>`、`<a>` 指向主机” | `kb/docs/web/hosted.md:36`“托管页面不让 `<img>`、`<iframe>`、`<a>` 指向主机” | 文档保留，这是托管的安全模型，要讲原因 |
| cookie 不进 document.cookie | `apps/web/AGENTS.md:60`“绝不写 `document.cookie`” | `kb/docs/web/hosted.md:33`“绝不写 `document.cookie`” | 同上 |
| zod 不 JIT | `apps/web/AGENTS.md:61`“两个入口最先 import `lib/zod-jitless.ts`” | `kb/docs/web/hosted.md:37`“两个入口最先 import `lib/zod-jitless.ts`” | 删文档里的（zod-jitless.ts 自己有注释） |
| 顶栏只认面包屑 | `apps/web/AGENTS.md:65`“顶栏不放返回键、状态牌和页面的操作” | `kb/docs/web/pages.md:18`“顶栏不放返回键、状态牌和页面的操作” | DESIGN.md「Navigation」还有一份；文档只讲页面之间怎么走 |
| 滚动位置 | `apps/web/AGENTS.md:66`“页面内换地址不想回顶部时加 `preventScrollReset`” | `kb/docs/web/pages.md:20`“在 `Link` 或 `navigate` 上加 `preventScrollReset`” | 删文档里的 |
| 主题只看 data-theme | `apps/web/AGENTS.md:67`“不写 `prefers-color-scheme`” | `kb/docs/web/pages.md:21`“不要再写 `prefers-color-scheme`” | 删文档里的 |
| WebAuthn 只经 runtime | `apps/web/AGENTS.md:68`“只有 `app/webauthn.ts` 引入 `@simplewebauthn/browser`” | `kb/docs/web/login-and-push.md:20`“只有 `app/webauthn.ts` 用它” | 删文档里的 |
| 不让浏览器忘掉别的主机的钥匙 | `apps/web/AGENTS.md:68`“主机怎么回答都不能让浏览器忘掉别的主机的钥匙” | `kb/docs/web/login-and-push.md:22`“主机怎么回答都不能让浏览器忘掉别的主机的钥匙” | 文档保留并讲原因（共用一个 RP） |
| service worker 不缓存 | `apps/web/AGENTS.md:69`“service worker 不缓存任何东西” | `kb/docs/web/login-and-push.md:47`“不缓存任何东西” | 文档讲为什么（不做离线，发版即新） |
| SW 不做第二个入口 | `apps/web/AGENTS.md:69`“不要把它改成 Rollup 的第二个入口” | `kb/docs/web/login-and-push.md:49`“单独打成一个不带哈希的经典脚本” | 删文档里的（AGENTS.md:32 也有） |
| 批注库的样式表 | `apps/web/AGENTS.md:70`“批注库 `@recogito/text-annotator` 的样式表没有加载” | `kb/docs/web/workbench.md:61`“不要引入库自己的样式表” | 删文档里的（index.css 有注释） |
| region 名「Issue 的会话」 | `apps/web/AGENTS.md:71`“会话列表那块的 region 名是「Issue 的会话」” | `kb/docs/web/workbench.md:43`“会话这块的 region 名是「Issue 的会话」，不能叫「会话」” | workbench.md:41 和 storybook.md:235 还各有一份；只留 AGENTS.md |

另有三处是开发命令，只该在 AGENTS.md：

- `apps/web/AGENTS.md:36`“开发模式下浏览器控制台里有 `window.vibench`” 对应 `kb/docs/web/pages.md:22`“开发模式下浏览器控制台里有 `window.vibench`”；
- `apps/web/AGENTS.md:22`“tsconfig.json（DOM）和 tsconfig.sw.json（webworker，只含 sw/）两份” 对应 `kb/docs/web/login-and-push.md:50`“`pnpm typecheck` 两份都跑”；
- `apps/web/AGENTS.md:13`“改托管壳用 `pnpm dev:hosted`” 对应 `kb/docs/web/hosted.md:24`“`pnpm dev:hosted`（端口 4623，没有 `/api` 代理）改托管壳”。

### 4. 历史痕迹和评审编号

- **讲过去的说法**：
  - `workbench.md:18`“没有旧的时间线和底部控制台”
  - `workbench.md:23`“以下是原来的 `PlanReviewPage`”
  - `workbench.md:27`“复用的组件只加了可选参数，不传时与原来一样”（整条都是重构记录）
  - `pages.md:51`“表单和原来一样（A18）”
  - `data.md:42`“原来的 5 秒重试不再拉起”
  - `hosted.md:45`“本机页面照旧只发请求”
- **「旧 Server」的兜底**：
  - `pages.md:29`“新字段在 `packages/http` 里是可选的（旧 Server 没有）”
  - `pages.md:43`“旧 Server 没有这个字段时两种都写”
  - `workbench.md:44`“旧 Server 不说设备时用项目的主设备”

  有版本闸门以后 Web 不会再和旧 Server 说话，这几句讲的是到不了的情况（见「顺带发现」6）。
- **只有写的人看得懂的编号**：
  - 决定号：`login-and-push.md:19`「决定 41」，`pages.md:18`「nav-redesign 的 brief 决定 26」，`pages.md:51`「A18」
  - 评审编号：`login-and-push.md:22`「C-O1」，`hosted.md:33`「C-O9」，`hosted.md:35`「C-O4」，`login-and-push.md:26`「B-O1」
  - 安全审阅的条号：`hosted.md:22`、`:36`、`:44`、`:45` 的「安全审阅第 16 / 4、11 / 10 / 5 条」
  - 计划里的编号：`hosted.md:23`「总 plan 风险 2」，`hosted.md:35`「PRD 功能 4」，`workbench.md:51`「M2 PRD「不做的事」」

  原因本身要保留，但要用文字写出来；评审和计划的链接集中放到文末，例如安全审阅是 `kb/reviews/2026-11-02-hosted-relay-security-review.md`。
- **正文里指向 session 记录**：`workbench.md:33`（`私有归档·2026-10-13-workbench-g.md`、`-h.md`），`hosted.md:36`（两份 hosted 的 session）。session 记录是过程，不是当前状态；实测的结论要么写进正文，要么去掉。
- **规格指针散在正文开头和条目里**：每份都有三到六处「规格见 `kb/plans/…`」。kb 的规则是指针放在文末。

### 5. 同一个概念散在几份里

| 概念 | 现在在哪 | 问题 |
|---|---|---|
| Agent 配置（选哪个、默认、跟随、怎么写） | `pages.md:72`、`:76`，`acceptance.md:16`，`prompts.md:30`–`31`，`workbench.md:44` | 跟随项写了三遍：`kb/docs/web/acceptance.md:16`“跟随项「跟随提示词页」，跟随时下拉框下面一行「当前：…」”；`kb/docs/web/pages.md:72`“跟随项只写「跟随提示词页」「与执行相同」”；`kb/docs/web/prompts.md:31`“`AgentPicker` 的跟随项是「与执行相同」”。各处的默认值（执行 plan、新建会话、合并、新 Issue 各不相同）没有一张表 |
| 启动的结果（startError、master_dirty） | `data.md:28`，`workbench.md:44`，`pages.md:54`、`:66` | `kb/docs/web/data.md:28`“启动类接口返回 2xx 也要看 `startError`”；`kb/docs/web/workbench.md:44`“成功（包括 `startError`：新会话已经建好”；`kb/docs/web/pages.md:66`“合并的响应和启动一样要看 `startError`。”；`kb/docs/web/pages.md:54`“启动时它是 2xx 的 `startError`，执行 plan 时是 409。” |
| Agent 在工作时先打断 | `workbench.md:44`、`:45`，`pages.md:66`、`:67`，`acceptance.md:24` | `kb/docs/web/workbench.md:44`“时是「打断并新建」，带 `interrupt: true`”；`kb/docs/web/workbench.md:45`“确认后带 `{ interrupt: true }`”；`kb/docs/web/pages.md:66`“按钮是「打断并合并」，带 `interrupt: true`”；`kb/docs/web/acceptance.md:24`“同样的打断和没合并的确认” |
| 通知 | `workbench.md:35`（页面开着时的系统通知），`login-and-push.md:35`–`49`（Web Push） | 两种提醒互不提及，读者不知道两条通道的分工 |
| 产物的查看 | `acceptance.md:37`（本机），`hosted.md:36`（托管），`login-and-push.md:47`（下载的 SW） | `kb/docs/web/acceptance.md:37`“`<img src>`、`<iframe src>`、下载、新标签页都用它” 只对本机构建成立，`kb/docs/web/hosted.md:36`“托管页面不让 `<img>`、`<iframe>`、`<a>` 指向主机”；`ArtifactViewer.tsx:55` 按 `artifacts.access.kind` 分两条路。下载经 SW 写了两遍：`kb/docs/web/login-and-push.md:47`“只接管同源的 `/__download/<id>`”，`kb/docs/web/hosted.md:36`“下载只经 service worker 的 `/__download/<id>`” |
| 退出登录 | `data.md:45`，`hosted.md:44`–`45` | `kb/docs/web/data.md:45`“退出登录时清掉交接的草稿。”；`kb/docs/web/hosted.md:45`“托管页面的退出登录”。讲登录的 login-and-push.md 反而没有退出登录，本机的退出登录做了什么，没有一处讲全 |
| Issue 表单（草稿、启动、设置） | `data.md:34`，`acceptance.md:16`，`pages.md:51`、`:68`、`:76`，`workbench.md:24` | 没有一处讲「草稿怎么变成启动、启动后还能改什么」 |
| 会话按什么显示、哪条是主会话 | `data.md:30`，`workbench.md:26`、`:43`、`:45` | `kb/docs/web/data.md:27`“按钮是否可用看会话，不看 Issue 的状态”和 `kb/docs/web/workbench.md:45`“可用的动作按这条会话算（`availableActions(issue, session)`）”是同一件事 |

## 分法

现在的七份是按代码区域分的，哪个目录归哪份。这样分有三个后果。第一，`pages.md` 只能用排除法描述（`pages.md:14`“写给要改 Workbench 和 Issue 页以外的页面与共用选择组件的人”）；根目录 AGENTS.md 也管它叫「其他页面」。第二，`data.md` 除了数据层，还装了会话的操作规则。第三，上表的概念各自散开。

### 方案 A（推荐）：按概念分成十份

| 新文档 | 回答什么 | 内容来自 |
|---|---|---|
| `data.md`（保留） | Web 的数据从哪来、什么时候算新的、接口版本不一致时页面怎么办 | data.md「缓存与时间线」「接口版本」 |
| `workbench.md`（保留） | 一个 Issue 在 Web 上怎么呈现、人在哪里处理它 | workbench.md（去掉标签页通知），加上 data.md「会话、按钮和启动的结果」，再加 Issue 的草稿、启动和设置 |
| `follow-ups.md`（由 acceptance.md 改名） | Code Review 和验收这些接力环节在 Web 上怎么开、怎么看结果 | acceptance.md，去掉选 Agent 的细节 |
| `agent-config.md`（新） | 一个会话用哪个 Agent、模型、effort，在哪选，默认是什么，怎么显示 | pages.md「Agent 选择」「Claude 运行方式」，acceptance.md「会话与 Agent」里选择的规则，prompts.md「附带设置」，workbench.md「新建会话」里的默认 Agent |
| `devices-and-worktrees.md`（新） | 会话在哪台机器、哪个目录运行，代码怎么取过去、怎么合回来 | pages.md「设备页」「在哪台设备上运行」「worktree Issue 的 worktree」 |
| `home-and-projects.md`（新） | 从哪进来、页面之间怎么走、首页和项目列表显示什么 | pages.md「顶栏、路由、滚动和主题」「首页和项目列表」「看板」 |
| `prompts.md`（保留） | 账号的提示词和会话模板在哪改、改了影响谁 | prompts.md，去掉「附带设置」 |
| `login.md`（由 login-and-push.md 拆出） | 怎么登录、通行密钥有什么限制、什么时候要再验一次 | login-and-push.md「登录与通行密钥」「敏感操作前的补验」「账号页」 |
| `notifications.md`（由 login-and-push.md 拆出） | Vibench 怎么提醒我、通知里显示什么 | login-and-push.md「推送通知」「主屏幕 App 和 service worker」，加上 workbench.md 的标签页标题和系统通知 |
| `hosted.md`（保留） | 托管 Web 怎么在不信任中转和主机内容的前提下工作 | hosted.md |

- **好处**：每份能用一句话说清读者和问题；Agent 配置、通知、Issue 表单各有一个家；`acceptance.md` 不再和 `kb/docs/acceptance.md`（验收走查）同名。那份讲的是开发时的真实走查，这份讲的是 Agent 验收这个功能。根目录 AGENTS.md 的索引里是 `kb/docs/acceptance.md`，`apps/web/AGENTS.md` 里是 `kb/docs/web/acceptance.md`，文件名一样，很容易拿错。
- **代价**：
  - 多 3 个文件，`apps/web/AGENTS.md`「文档」一节从 7 行变成 10 行。
  - 代码里只有一处注释指向这七份：`SessionHeader.tsx:44` 指向 `workbench.md`，讲的会话总结仍留在 workbench.md，注释不用改。
  - 根目录 AGENTS.md 那一句里列的七个主题要改。
  - 文档都是今天建的，别处没有链接。
- **时机**：派发方的单文件搬迁（`cd12aaa`）已经提交。在改写的同一轮里换分法，不要先挪再改，否则每段要动两次。

### 方案 B：七份不动，只挪四处

1. data.md「会话、按钮和启动的结果」移到 workbench.md；
2. workbench.md 的标签页通知移到 login-and-push.md；
3. acceptance.md 改名为 follow-ups.md；
4. pages.md 改标题为「其他页面：……」并按小节写清各自的读者。

代价是 pages.md 仍然回答不了一个问题，Agent 配置仍然散在四份里，以后新增的页面还会继续往 pages.md 里塞。

## 逐篇说明

### data.md

- **读者和问题**：开头的五个问题里，「按钮按什么判断可用」不属于数据层（见上面「读者和问题」）。
- **命名**：「数据层」是开发者的说法，读者正是开发者，可以保留。
- **细节层级**：
  - 这几处主要是单文件细节：
    - `:18`–`:21` 回合号的计算，`Timeline.turnsBefore`、`prependOlder`、`turnNumbers`、`Entries`、`isTurn`、`data-no-turn`；
    - `:26` mutation key；
    - `:41`–`:42` 请求头名、428/400/409 的错误信封、推送 ready 的握手；
    - `:44` 提示放在哪个吸顶容器、`--top-banners-height`；
    - `:45` 每种草稿的 key 名和 `useHandedOverDraft`。
  - 要保留并改写成概念的：
    - 三种来源乱序到达，所以只有一个写入口；
    - 一个较新的 Issue 可能带着较旧的会话；
    - 时间线增量更新的原因；
    - 先接上推送再读第一页的原因；
    - 回合号从会话开头数，靠 Server 给的 `turnsBefore`，不算回合的块不占号；
    - 版本闸门什么时候查、不一致时页面怎样，以及本机和托管刷新策略的不同和原因；
    - 哪些草稿会带过刷新、哪些不会（这份清单对判断产品行为很有用，改成表）。
- **读者渗透**：
  - `:29` 写了指示灯的三种颜色和面板放在 Issue 栏的哪两块，这是 Issue 栏的显示规则。灯色 DESIGN.md 已有：`kb/docs/web/data.md:29`“只能手动时是白灯、继续发出途中是琥珀色” 对 `apps/web/DESIGN.md:423`“the lamp is unlit while the server will continue at the reset”。
  - `:26`–`:30` 整节讲会话操作，不是数据层。
- **重复与矛盾**：

| 类型 | 本文 | 对方 | 处理 |
|---|---|---|---|
| 不符 | `kb/docs/web/data.md:30`“执行 plan、合并、用户新建都会另起一条” | `kb/docs/server-api.md:1674` 起「开始接力」：Code Review 和验收也各开一条新会话 | 补上接力 |
| 不符 | `kb/docs/web/data.md:30`“例如 `lib/plan-review.ts` 的 `handoverNote`” | `apps/web/src` 里没有地方调用 `handoverNote`，只有 `test/plan-review.test.ts` 在用 | 换一个还在用的例子，或删掉例子 |
| 重复 | `kb/docs/web/data.md:20`“没有消息也没有步骤的块不算回合” | `kb/docs/server-api.md:1404`“Web 把这种块逐条显示，不给回合号”；`kb/docs/server-api.md:1406`“靠 `turnsBefore` 把回合从会话开头数起”；`apps/web/DESIGN.md:545`“A block with neither a message nor a step is no turn” | 回合怎么数是 Web 的规则，家在 data.md；server-api 只留 `turnsBefore` 的定义，DESIGN 只留卡片的样子 |
| 重复 | `kb/docs/web/data.md:22`“给 `endsBlock` 加结束 kind、或者改 `NOT_CONTENT` 时” | `kb/docs/server-api.md:1408`“改了其中一边的规则，另一边也要改，否则回合号会偏” | 同上，另见 AGENTS.md:43 |
| 重复 | `kb/docs/web/data.md:16`“较新的 Issue 可能带着较旧的会话” | `kb/docs/server-api.md:1022`“`updatedAt` 较早的副本比手里的旧，丢掉即可” | 「丢掉即可」是浏览器的做法，归 data.md |
| 缺 | `kb/docs/web/data.md:17`“时间线的缓存只由推送和显式读取更新” | `kb/docs/server-api.md:2000` 起「通道不保存历史」写了重连后怎么补拉、范围外的推送怎么暂存、合并时谁优先 | 这是 `sync.ts` 的客户端做法，搬进 data.md「时间线」 |
| 重复 | `kb/docs/web/data.md:34`“只有空白的标题、描述、额外验收要求、消息、项目名称不能提交” | `kb/docs/server-api.md:25`“只有空白的内容被拒绝” | 字段清单指向 server-api |
| 重复 | `kb/docs/web/data.md:45`“并在 `全局/版本` 加一个「刷新后」的故事” | `kb/docs/storybook.md:212`“新加一种要交接的草稿，在这里加一个「刷新后」的故事” | 删 data.md 的（AGENTS.md:53 还有一份） |
| 缺 | `kb/docs/web/data.md:28`“启动类接口返回 2xx 也要看 `startError`” | 启动失败的说法只在 `kb/docs/storybook.md:176`“操作区和看板上是 `启动失败：<原因>`” | 用户看到的说法写进「会话的操作」 |

- **改写后的提纲**（方案 A 下的 `data.md`）：
  1. 开头：给想知道 Web 的数据从哪来、什么时候算新、接口版本变了页面怎么办的人。
  2. 一份缓存，一个写入口：三种来源（推送、操作的响应、重新读取）乱序到达；按每样东西的更新时间留较新的；Issue 和它带的会话分开比较。
  3. 时间线：为什么增量而不整体重读；先接推送再读第一页；往前翻页；重连后补拉什么（从 server-api 搬来）。
  4. 回合号：从会话开头数，`turnsBefore` 的含义；什么块不算回合、为什么不占号；Web、Server、假 Server 用同一套规则（指向 AGENTS.md 的不变量）。
  5. 接口版本闸门：什么时候查、两个版本都一致才发；不一致时读的保留、写的立刻失败、不跳登录页；提示怎么说；本机只提示刷新，托管在可信时自动刷新一次，以及原因。
  6. 刷新前的草稿交接：一张表，列出哪些草稿带过刷新、哪些不带；写不下时不刷新；退出登录时清掉。
  7. 相关代码与规格：`sync.ts`、`timeline.ts`、`turns.ts`、`version-gate.ts`、`reload-drafts.ts`、对应测试，以及 `kb/plans/2026-10-29-hosted-pwa-relay/api-version.md`。
  - 移出的：「会话、按钮和启动的结果」去 workbench.md「会话的操作」；「用户写的内容」里「有标题能存草稿、有描述才能启动」「额外验收要求不填发 null、不拼进第一条消息」两句去 workbench.md「草稿、启动和设置」，其余由根目录 AGENTS.md 和 agent-messages.md 承接。

### workbench.md

- **读者和问题**：开头点了七个部件、五个问题。改成「一个 Issue 在 Web 上怎么呈现、人在哪里处理它」就能概括。
- **命名**：「Issue 页与 Workbench」是用户用的词，好。
- **细节层级**：全组最重（13830 字、335 处反引号）。
  - 这几节主要是单文件细节：
    - `:17` SessionPane、跟随到底、回合卡的组件拆法、`data-item-id`；
    - `:25` `WorkbenchContext` 的字段清单；
    - `:27` 复用组件的可选参数（整条可删）；
    - `:29` 时长每 30 秒走一次；
    - `:33` 活动的纯函数清单；
    - `:40` 收起头部的两个阈值；
    - `:43` aria 名、`data-*` 属性、列宽；
    - `:49` 的 `SessionTitle`、`use-session-title.ts`；
    - `:50` 定位的读页上限、高亮 1.5 秒、滚动的细节；
    - `:58` `useEntryVersion`、`sync.ensureVersion`。
  - 要保留并改写成概念的：
    - 两个页面共用 Issue 栏和会话栏，页面只决定链接去哪、会话栏放在哪；
    - 各宽度下怎么排（一张表）；
    - 显示哪条会话、什么时候回到主会话（见上面的改写示例）；
    - 旧会话也能写，以及它的提问和 plan 在哪回答；
    - 选中的卡片离开当前 Tab 时留在原位；
    - 头部按状态露出哪些操作（一张表）；
    - 区块的顺序；
    - 动态里新的在上、哪些画成卡片、摘录和全文；
    - 一次只展开一条会话；
    - 卡片上的回合数可能比回合卡的号大，以及原因；
    - 会话总结的几种状态，刷新和重新查找的区别；
    - 从动态定位到会话的行为；
    - plan、版本、审阅页和批注的自动保存；
    - 布局存在这个浏览器里、坏了回到默认。
- **读者渗透**：
  - 写给写故事的人的：`:39`“故事用 `workbench-story-kit.ts` 的 `findIssueHeader`、`openHeaderMenu`、`chooseFromHeaderMenu`、`headerMenuItems`”，`:40`“故事按 `data-issue-header`”，`:41` 和 `:43` 的 region 名。这些归 storybook.md 和 AGENTS.md:71。
  - 视觉规格，DESIGN.md 已有：`:21` 640 像素以下一行怎么排，`:43` info 的省略顺序，`:49` 头部的高度，`:41` 三种区块的样子和 token。
- **重复与矛盾**：

| 类型 | 本文 | 对方 | 处理 |
|---|---|---|---|
| 不符 | `kb/docs/web/workbench.md:41`“黄框用 `pending-*` 三个 token，别处不用” | 同一份 `kb/docs/web/workbench.md:42`“和待你处理一样的黄框”；代码里 `IssueActivity.tsx:277`、`IssueColumn.tsx:315`（收起时的小块）、`home/WaitingBlock.tsx:55` 都用这组 token | 删这半句，token 的用处归 DESIGN.md（DESIGN.md:309 的「Nowhere else」同样漏了首页） |
| 缺 | `kb/docs/web/workbench.md:49`“`SessionConfiguration` 的 Agent 配置” | `kb/docs/server-api.md:2014`“会话头部显示配置快照和实际观测模型，二者不同时明确提示” | 这是会话栏的显示规则，搬进「Session 栏」 |
| 渗透 | `kb/docs/web/workbench.md:42`“由 `activityTimeline` 排成新的在上” | `kb/docs/server-api.md:822`“客户端需要新的在上时反转列表” | server-api 只写「从旧到新」 |
| 重复 | `kb/docs/web/workbench.md:56`“失效的旧提问只读展示并保留可复制的未发送草稿” | `kb/docs/server-api.md:1376`“Web 取消卡片上的编辑和提交”；`kb/docs/storybook.md:122`“失效不清草稿，已回答才清除” | 家在 workbench.md；storybook.md 里「复制失败时」那半句搬过来 |
| 重复 | `kb/docs/web/workbench.md:51`“重新读时 Server 读完才回答、其间不写 `locating`” | `kb/docs/server-api.md:1121`“读的过程中不写 `locating`：客户端在等回答时自己显示正在读” | web 留「等回答时自己写正在读」并指过去 |
| 重复 | `kb/docs/web/workbench.md:49`“头部最多占四成多高” | `apps/web/DESIGN.md:544`“never takes more than about two fifths of the pane” | 视觉规格只留 DESIGN.md；代码是 `max-h-[45%]`，DESIGN 的说法偏小 |
| 重复 | `kb/docs/web/workbench.md:43`“info 从后往前省略” | `apps/web/DESIGN.md:536`“Short of room the info gives way from its end” | 删本文的 |
| 重复 | `kb/docs/web/workbench.md:21`“640 像素以下每行两行（名称在上、info 在下）” | `apps/web/DESIGN.md:522`“The pending action's label takes its whole row there, its reason never cut” | 删本文的 |
| 重复 | `kb/docs/web/workbench.md:39`“草稿露出编辑和启动” | `apps/web/DESIGN.md:535`“the primary 验收通过 when what waits can end the issue” | 露出什么操作是业务规则，家在 workbench.md；DESIGN 只写样子 |
| 重复 | `kb/docs/web/workbench.md:20`“中间段太长按 12rem 截断” | `kb/docs/web/pages.md:18`“名字太长按 12rem 截断”；`apps/web/DESIGN.md:458`“is cut at 12rem with its whole text on hover” | 只留 DESIGN.md |
| 重复 | `kb/docs/web/workbench.md:22`“640 像素以下 `summary={false}`” | 同一份 `kb/docs/web/workbench.md:51`“640 像素以下的会话页不显示总结” | 留一处 |

- **改写后的提纲**（方案 A 下的 `workbench.md`）：
  1. 开头：给想知道一个 Issue 在 Web 上怎么呈现、人在哪里处理它的人。
  2. 两个页面，一套部件：Workbench（桌面）和 Issue 页（桌面两栏、手机）共用 Issue 栏和会话栏；各宽度下怎么排（一张表）；页面只决定链接和会话栏放在哪。
  3. 显示哪条会话：主会话和较早的会话；记在地址上；什么时候跟到新的主会话；旧会话也能写，以及它的提问和 plan 在哪回答。
  4. Workbench 的侧栏：Tab 怎么分、选中的卡片暂留并盖牌子、标签页标题（系统通知去 notifications.md）。
  5. Issue 栏：区块的顺序和三种样子；头部按状态露出哪些操作（表）；滚动后收起；动态（新的在上、卡片还是一行、等你的那一行、隐藏细节、摘录和全文）。
  6. 会话列表和会话栏：一行一条、一次展开一条、卡片显示什么；会话栏的头部（title 可改、Agent 配置的快照和观测到的模型、总结的几种状态）；回合卡；从动态定位到会话。
  7. 会话的操作（从 data.md 搬来）：按会话判断可用、哪些只给主会话；启动类操作的 2xx 不等于启动成功；Agent 在工作时先确认打断（新建、验收通过、取消、合并都是这个规则）；等额度不是故障；新建会话（模板由 Server 渲染、替换前先问、默认 Agent）。
  8. 草稿、启动和设置：草稿停在 Issue 页；有标题能存、有描述才能启动；已启动的设置页能改什么、只影响之后的会话（Agent 一行指向 agent-config.md，设备一行指向 devices-and-worktrees.md）。
  9. 提问和 plan 审阅：提问卡片在手机上一页一题、草稿存在哪；plan 是 Issue 的 item，每次退出 plan mode 是一版，状态在版本上；审阅页（全文、切版本不留浏览记录、批注自动保存、冲突时保留用户写的内容）。
  10. 布局记忆：存了什么、存在哪、坏了怎么办。
  11. 相关代码与规格。

### acceptance.md

- **读者和问题**：开头还算清楚，但「会话与 Agent」那一条（`:16`，1016 字）讲的主要是怎么选 Agent，和接力本身是两件事。
- **命名**：建议改名为 `follow-ups.md`。理由有两个。一是和 `kb/docs/acceptance.md`（验收走查）同名，概念完全不同。二是这份讲的是整个接力（Code Review 和验收），`lib/follow-ups.ts`、`kb/plans/2026-10-26-follow-up-sessions.md`、server-api「接力与 Agent 验收」都用「接力」这个词。标题可以叫「接力：Code Review 与 Agent 验收」。
- **细节层级**：
  - 这几处主要是单文件细节：
    - `:16` 的 `followUpRequestBody`「八项」和 effort 的写法、`rowsToCheck`、`sessionAgentsProblem`；
    - `:24` 的 `useAcceptanceBatch`、`reportOpening`；
    - `:29` 和 `:33` 的 `touchReviews`、`touchAcceptances`，以及「300 毫秒后重新读」；
    - `:37` 的 `useArtifactText`、`useArtifactFileState`。
  - 要保留并改写成概念的：
    - 接力是什么、下一环由 Server 算、Web 不推断；
    - 三行设置的默认值；
    - 结论、报告、自我验收在会话行、卡片、会话栏顶部各显示什么（一张表）；
    - 待你处理的三种卡片和它们的按钮；
    - 作废的一批照样显示并标出；
    - 批次不推送，所以交上、作废时要重读；
    - 产物按类型怎么看；
    - HTML 的沙箱为什么不能和页面同源。
- **读者渗透**：`:24` 结论标的颜色和形状，DESIGN.md 已有：`kb/docs/web/acceptance.md:24`“边和底下一道，通过绿、不通过红、不认识的虚线” 对 `apps/web/DESIGN.md:334`“the rim and the 3px band at its foot in the verdict's colour”。
- **重复与矛盾**：

| 类型 | 本文 | 对方 | 处理 |
|---|---|---|---|
| 不符 | `kb/docs/web/acceptance.md:24`“关着自动验收时主会话做完后自己验收（自我验收）” | `kb/docs/server-api.md:1253`“没有下一环时再加自我验收”；`kb/docs/server-api.md:1701`“没有下一环的 Code Review 可以同时拥有报告与自我验收结论”；Server 的 `session-note.ts` `followUpUsage`：Code Review 会话后面没有下一环时也自我验收 | 改成「接力的最后一环自己验收」；`:25`“别的会话都没有这一块”同样要改（`SessionAcceptance.tsx:20` 按 `source !== 'acceptance'` 判断，Code Review 会话交了结论也显示「自我验收」） |
| 不符 | `kb/docs/web/acceptance.md:16`“会话与 Agent 和额外验收要求，一起 `PATCH`” | `kb/docs/server-api.md:882`“（`PATCH` 带上它即可，已启动的也能改）”；`IssueFormPage.tsx:112` 发的是 `{ ...request, claudeRuntimeOverride: override }` | 设置页还能改 Claude 运行方式 |
| 不符 | `kb/docs/web/acceptance.md:16`“已结束的不能改” | `kb/docs/server-api.md:467`“已启动的 Issue（包括已结束的）可以改额外验收要求” | Web 只是不给入口（`IssueMeta.tsx:143`），直接打开编辑地址仍是设置页（`IssueFormPage.tsx:76`）。改成「已结束的 Issue 不给修改入口」，本意待定，见「顺带发现」8 |
| 不符 | `kb/docs/web/acceptance.md:12`“Server 的规则见 `kb/docs/server-api.md`「验收设置与登记」” | `kb/docs/server-api.md:540`“接力设置与登记”（粗体段，不是标题） | 改指向 server-api「接力与 Agent 验收」 |
| 不符 | `kb/docs/web/acceptance.md:29`“手机页的交接处写「开始 Code Review」” 和 `kb/docs/web/acceptance.md:41`“手机页的交接处写「开始验收」” | `kb/docs/storybook.md:239`“交接处的那句话按下一条会话的 `source` 写”；`handoverNote` 在 `src` 里没人调用，重做 Issue 页后没有这句交接了 | 删这两句 |
| 不完整 | `kb/docs/web/acceptance.md:37`“`<img src>`、`<iframe src>`、下载、新标签页都用它” | `kb/docs/web/hosted.md:36`“托管页面不让 `<img>`、`<iframe>`、`<a>` 指向主机” | 写明这一节讲本机页面，托管的见 hosted.md |
| 重复 | `kb/docs/web/acceptance.md:37`“不能加 `allow-same-origin`” | `kb/docs/server-api.md:1576`“不能加 `allow-same-origin`” | Web 怎么嵌入是 Web 的规则，server-api 只留响应头的 CSP |
| 重复 | `kb/docs/web/acceptance.md:16`“这台设备用不了或没有时是 Opus xhigh” | `kb/docs/storybook.md:197`“这台设备用不了或没有时是 Opus xhigh” | 家在 agent-config.md，storybook.md 只列故事 |
| 重复 | `kb/docs/web/acceptance.md:29`“第一条消息 `origin: 'review'`” | `kb/docs/agent-messages.md:39`“Code Review 会话的第一条” | 第一条消息由谁拼、标什么 origin，归 agent-messages.md；本文只留时间线和动态上的说法 |

- **改写后的提纲**（`follow-ups.md`）：
  1. 开头：给想知道 Code Review 和验收这些接力环节在 Web 上怎么开、怎么看结果的人。
  2. 接力是什么：执行之后可以接 Code Review、再接验收，每一环是一条新会话；下一环由 Server 按现在的设置算，Web 不推断。一段话，再指向 server-api。
  3. 在哪开：Issue 表单「会话与 Agent」的两个开关和默认值（验收开、Code Review 关）；已启动的 Issue 在设置页改，只影响之后的会话；用的 Agent 怎么选见 agent-config.md。
  4. 接力进行中：申请在会话行和卡片上的样子、取消，以及取消被拒时说什么。
  5. 结论和报告：验收结论（通过、不通过、不认识）、Code Review 报告（没有结论，样子是中性的）、接力最后一环的自我验收；在会话行、卡片、会话栏顶部各显示什么（一张表）。
  6. 待你处理：验收通过等你确认；验收不通过可以开返工；没交结论或报告时要回复它（一张表）。
  7. 验收记录和 Code Review 记录：每交一次是一版；作废的照样显示并标出；什么时候重读（批次不推送）。
  8. 产物的查看（本机页面）：按类型怎么看；存在设备上的大文件先问状态；HTML 的沙箱为什么不能同源；托管页面见 hosted.md。
  9. 相关代码与规格。

### pages.md

- **读者和问题**：`:14` 用排除法定义读者，概括不了。建议按方案 A 拆成三份。
- **命名**：「顶栏、首页、项目、设备与 Agent 选择」是五个主题的拼盘。
- **细节层级**：
  - 这几处主要是单文件细节：
    - `:18` `TopBar` 的参数签名和 `Crumb` 的几种拼法；
    - `:19` 路由表在哪；
    - `:20` ScrollRestoration 的位置；
    - `:21` 主题的存储键；
    - `:30` 项目统计的重读时机；
    - `:34` 看板的组件；
    - `:39` `device.updated` 的缓存处理；
    - `:63` `WorktreeStatePlate`；
    - `:65` `WorktreeBadge` 放在哪；
    - `:72` `useAgentPresets`、`sync.refreshAgentPresets()`。
  - 要保留并改写成概念的：
    - 首页三块各读各的，Issue 部分全从 Workbench 的卡片算；
    - 「Agent 在工作」的定义（首页、项目列表、Workbench 的灯一致）；
    - 待你处理一行按原因给什么按钮；
    - 项目列表按类别的 type 分列；
    - 设备页怎么认出新配对的设备；
    - 额度只显示 Server 给的；
    - 升级没完成时给什么办法；
    - 选设备的规则，以及启动去哪台和 Server 算法一致；
    - 主设备有未提交的改动时先问；
    - worktree 的状态来自观测；
    - 重建和回收是异步的；
    - 结束前没合并要确认；
    - Agent 选择的三种来源和各处的默认；
    - Claude 运行方式只记差异、会话存快照。
- **读者渗透**：
  - 写给写故事的人的：`:18` `expectPageTitle`，`:20`“写一个从应用内链接进去的故事守着它”。这两条归 storybook.md，storybook.md:187 已有 ScrollRestoration 的故事。
  - 开发工具：`:22` `window.vibench`。
  - 视觉规格：`:18` 面包屑的截断和手机上的 h1。
- **重复与矛盾**：

| 类型 | 本文 | 对方 | 处理 |
|---|---|---|---|
| 不符 | `kb/docs/web/pages.md:72`“一份配置怎么写只有一处” | `apps/web/DESIGN.md:537`“`Claude Code · claude-opus-5-5 · Effort high`”；`SessionCard.tsx:79`、`SessionConfiguration.tsx:27` 各自拼「· Effort x」，`IssueMeta.tsx:103` 另有一个同名的 `agentLine` | 限定为「选择组件和提示词列表里只有一处」，并写明会话配置区用的是带「Effort」的另一种写法 |
| 漂移 | `kb/docs/web/pages.md:72`“执行 plan 和新建会话默认是 Issue 的执行配置” | `kb/docs/server-api.md:380`“执行 Plan 弹窗优先选最近使用的 preset，没有时沿用规划快照。” | 本文对（`ExecutePlanDialog.tsx:42` 用 `defaultSessionSelection(issue)`）；server-api 这句过时，而且讲的是弹窗，不该在 server-api |
| 渗透 | `kb/docs/web/pages.md:72`“会话展示区分配置快照与 `observedModel`，规则见 `kb/docs/server-api.md`。” | `kb/docs/server-api.md:2014`“会话头部显示配置快照和实际观测模型，二者不同时明确提示” | 指向反了，显示规则搬进 web 文档 |
| 重复 | `kb/docs/web/pages.md:72`“`Claude Code · claude-opus-5-5 · high`” | `kb/docs/server-api.md:379`“Web 显示为 Agent 名 · 模型 id · effort” | 只留 web |
| 重复 | `kb/docs/web/pages.md:41`“`expired` 保留数值并说「已过重置时间，待下次会话更新」” | `kb/docs/server-api.md:2070`“提示「已过重置时间，待下次会话更新」” | 文案是 Web 生成的（`lib/devices.ts`），只留 web |
| 重复 | `kb/docs/web/pages.md:40`“页面按 `upgrade.since` 定时重新读取” | `kb/docs/server-api.md:2080`“页面可用 since 设置刷新计时” | 只留 web |
| 重复 | `kb/docs/web/pages.md:42`“不看列表里新出现了谁” | `kb/docs/server-api.md:362`“页面用 deviceId 查询设备是否在线，不能从新增设备列表推测。” | 只留 web |
| 重复 | `kb/docs/web/pages.md:30`“五个类别按 `type` 对到五列（不按名字）” | `kb/docs/server-api.md:444`“Web 按 `type` 对应到列，不按 `name`。” | 只留 web |
| 重复 | `kb/docs/web/pages.md:53`“已有会话的设备、Issue 的默认设备、主设备” | `kb/docs/server-api.md:2089`“目标为已有会话的设备，其次 Issue 默认设备，再次项目主设备。” | 规则的家在 server-api，web 写「和 Server 一样算」并指过去 |
| 重复 | `kb/docs/web/pages.md:55`“执行 plan 默认在规划会话的设备上” | `kb/docs/server-api.md:2094`“用于执行弹层默认选中规划设备” | 只留 web |
| 重复 | `kb/docs/web/pages.md:76`“只记和 Agents 页不同的项” | `kb/docs/server-api.md:884`“只记差异” | 规则在 server-api，web 只讲「已改」按现在的设置算 |
| 重复 | `kb/docs/web/pages.md:76`“内置默认只在 Server，Web 不另存一份” | `kb/docs/server-api.md:872`“用接口返回的 `builtIn`，不另写一份” | 只留一处 |
| 重复 | `kb/docs/web/pages.md:39`“`device.updated` 只带列表的结构” | `kb/docs/server-api.md:2034`“客户端收到后重新取详情”（`:2052`、`:2074` 又各写一次） | server-api 只说推的是列表结构 |
| 重复 | `kb/docs/web/pages.md:18`“名字太长按 12rem 截断” | `apps/web/DESIGN.md:458`“is cut at 12rem with its whole text on hover” | 只留 DESIGN.md |
| 缺 | `kb/docs/web/pages.md:51`“不就绪和离线的设备列出原因、不能选” | `kb/docs/storybook.md:174`“worktree 时子设备照样列出但不能选” | worktree Issue 只能在主设备上运行，这条显示规则搬进本文 |
| 重复 | `kb/docs/web/pages.md:20`“写一个从应用内链接进去的故事守着它” | `kb/docs/storybook.md:187`“这两个守的是 `AppLayout` 的 `ScrollRestoration`” | 归 storybook.md |

- **改写后的提纲**（拆成三份）：
  - `home-and-projects.md`：
    1. 开头：给想知道从哪进入 Vibench、页面之间怎么走、首页和项目列表显示什么的人。
    2. 页面之间怎么走：面包屑；手机上只有「‹ 上一级」，走路由、不走浏览器后退；后退回到离开时的位置；三种主题跟随系统。
    3. 首页：三块各读各的、互不阻塞；Issue 部分来自 Workbench 的卡片，不另读接口；「Agent 在工作」的定义；待你处理一行按原因给按钮（一张表）；最近动过的 Issue 怎么排。
    4. 项目列表：五类按 type 分列；数字链到按类别筛选的列表。
    5. 看板：哪些列、拖动、启动失败留在 In Progress。
    6. 相关代码与规格。
  - `devices-and-worktrees.md`：
    1. 开头：给想知道会话在哪台机器、哪个目录运行，代码怎么取过去、怎么合回来的人。
    2. 设备页：列表和详情；添加设备时怎么认出是哪台；升级中和升级没完成；额度只显示 Server 给的；授权访问什么时候能按；移除。
    3. 在哪台设备上运行：选设备的时机；只有主设备时不显示；不就绪的不能选；worktree Issue 只能在主设备上运行；启动去哪台；从主设备取代码，以及未提交的改动要先问。
    4. worktree：状态来自最近一次观测；重建和回收是异步的；合并（预览、打断并合并、结果看 startError）；结束前没合并要确认。
    5. 推回主设备的分支。
    6. 相关代码与规格。
  - `agent-config.md`：见下面 prompts.md 之后的单独一节。

### prompts.md

- **读者和问题**：开头清楚。「提示词页」是用户用的词，好。
- **细节层级**：
  - 这几处主要是单文件细节：
    - `:15`–`:17` 路由、组件名、`navigate` 的参数；
    - `:18` `useLeaveGuard`、`useReportDirty`、`LeaveQuestion`；
    - `:24` 变量插入怎么实现；
    - `:30`–`:31` 的 query key 和 `sync.store*`。
  - 要保留并改写成概念的：
    - 列表按用途分组，顺序由 Web 定，Server 多出的进「其他」，不会丢；
    - 七个提示词各影响谁、什么时候生效；
    - 编辑框是盖在保存的内容上的草稿；
    - 预览由 Server 渲染，以及可选 Issue 的范围；
    - 离开确认；
    - 内置返工就是返工提示词；
    - 模板名唯一；
    - 附带设置里的三个原因：只给 Claude，是因为 Codex 没有只读的辅助会话；目录读一台设备，是因为提示词页不属于项目；设备上没有所选模型也能存，是因为 Side Agent 在会话所在的设备上运行。
- **重复与矛盾**：

| 类型 | 本文 | 对方 | 处理 |
|---|---|---|---|
| 重复 | `kb/docs/web/prompts.md:22`“Code Review 是 Code Review 会话的第一条消息” | `kb/docs/agent-messages.md:39`“Code Review 会话的第一条”；`kb/docs/server-api.md:1774`“Code Review（`review`，Code Review 会话的第一条消息）” | 每个提示词用在哪，家在 agent-messages.md；本文只写页面上怎么说「影响谁」 |
| 重复 | `kb/docs/web/prompts.md:35`“模板接口对它是 409 `template_builtin`” | `kb/docs/server-api.md:1862`“返回 409 `template_builtin`” | 本文只留规则，不写错误码 |
| 重复 | `kb/docs/web/prompts.md:16`“右边 320 像素的变量和附带设置” | `apps/web/DESIGN.md:597`“a 320px column on the right” | 只留 DESIGN.md |
| 重复 | `kb/docs/web/prompts.md:31`“`AgentPicker` 的跟随项是「与执行相同」” | `kb/docs/web/pages.md:72`“跟随项只写「跟随提示词页」「与执行相同」” | 并入 agent-config.md |

- **改写后的提纲**：
  1. 开头：给想知道账号级的提示词和会话模板在哪改、改了影响谁的人。
  2. 七个提示词：一张表，列出名称、谁收到、什么时候生效；正文规则指向 agent-messages.md。
  3. 页面怎么组织：列表按用途分组、一个提示词、一个会话模板。
  4. 编辑、保存和预览：原样保存；草稿盖在保存的内容上；变量；预览由 Server 渲染，以及可选的 Issue；恢复默认；离开确认。
  5. 会话模板：内置返工、模板名唯一、默认 name 和正文。
  6. 附带设置：只说页面上有、各自保存，规则指向 agent-config.md。
  7. 相关代码与规格。

### 新的 agent-config.md（方案 A）

这份现在不存在，内容散在四份里。提纲：

1. 开头：给想知道一个会话用哪个 Agent、模型、effort，在哪选，默认是什么，怎么显示的人。
2. 一份配置的三种来源：preset、细选、跟随（跟随提示词页 / 与执行相同）；未知或失效的值保留并提示，不悄悄换掉。
3. 在哪选、默认是什么：一张表，行是新 Issue 的执行、Issue 设置、执行 plan、新建会话、合并、Code Review、验收、Side Agent，列是默认值和用过之后会不会记成最近使用。
4. 怎么写：选择组件和提示词列表用「Agent · 模型 · effort」，会话配置区用带「Effort」的写法；会话显示的是创建时的快照和实际观测到的模型（从 server-api.md:2014 搬来）。
5. Claude 运行方式：账号一份在 Agents 页；Issue 只记和账号不同的项，所以「已改」每次按现在的设置算；会话存快照，Codex 和旧会话没有。
6. 附带设置：Side Agent 只能选 Claude、目录读哪台设备、设备上没有也能存，以及原因。
7. 相关代码与规格。

### login-and-push.md

- **读者和问题**：标题和开头是「登录」「推送」两个问题。两边共用的只有补验（开启通知时要补验）和退出登录，建议拆成两份。
- **细节层级**：
  - 这几处主要是单文件细节：
    - `:20` runtime 接口的四个方法名；
    - `:30` 二维码的组件和颜色；
    - `:31` 菜单里用户名那一行；
    - `:40` 的 `sync.store*`；
    - `:46` manifest 和图标的生成命令；
    - `:47` worker 的事件清单；
    - `:48` `Notification.data` 的结构、旧版 worker 的消息；
    - `:49`–`:50` 构建和类型检查。
  - 要保留并改写成概念的：
    - 两种入口两种登录方式，以及为什么本机入口不给通行密钥；
    - 所有主机共用一个 RP 带来的限制，和「只有确认是本主机不认识的钥匙才让浏览器忘掉」的原因；
    - 失败怎么归类；
    - 补验：哪些操作、5 分钟、每次重发前都要用户点一下、为什么要在点按里直接调起；
    - 账号页：删最后一把能用的钥匙前提醒、连接新设备的链接 15 分钟一次性；
    - 通知的四种状态；
    - 开启必须在点按里；
    - 以 Server 的列表为准，以及为什么不在启动时自动重订；
    - 通知显示内容的条件（这台主机、版本一致、开着），否则只说有新的待处理事项；
    - service worker 只做通知和托管下载、不缓存，以及原因。
- **读者渗透**：
  - 写给写故事的人的：`:20`“故事里它是假 Server 的 `server.webauthn`”，`:35`“故事里是假 Server 的 `server.pushClient`”。归 storybook.md，那边更全，见下表。
  - 视觉规格：`:30` 二维码的颜色。
- **重复与矛盾**：

| 类型 | 本文 | 对方 | 处理 |
|---|---|---|---|
| 不符 | `kb/docs/web/login-and-push.md:35`“接口见 `kb/docs/server-api.md`「推送通知」” | `kb/docs/server-api.md:157`“## Web Push 通知”；server-api 另有讲 SSE 的「推送」（`:1975`） | 改成「Web Push 通知」，否则容易被带到 SSE 那一节 |
| 漂移 | `kb/docs/web/login-and-push.md:20`“按 `world.webauthn` 演取消、已经注册过、不支持、挂起” | `kb/docs/storybook.md:66`“`not_supported` 是有 WebAuthn、面板却抛 `NotSupportedError`” | 本文的清单不全；删掉，只留 storybook.md |
| 重复 | `kb/docs/web/login-and-push.md:35`“故事里是假 Server 的 `server.pushClient`” | `kb/docs/storybook.md:68`“浏览器的 Web Push（`server.pushClient`” | 删本文的 |
| 重复 | `kb/docs/web/login-and-push.md:26`“每次重发前都有一次用户的点按，不自己循环” | `kb/docs/server-api.md:333`“补验成功后把原请求重发一次” | 「网页的做法」整段只留 web |
| 重复 | `kb/docs/web/login-and-push.md:22`“主机怎么回答都不能让浏览器忘掉别的主机的钥匙” | `kb/docs/server-api.md:290`“所以网页只在 `passkey_unknown`” | 网页什么时候让浏览器忘掉，归 web |
| 重复 | `kb/docs/web/login-and-push.md:48`“tag 是 `vibench:<hostId 或 local>:<issueId>`” | `kb/docs/server-api.md:218`“用 tag `vibench:<hostId 或 local>:<issueId>`” | server-api 自己也说 tag 由 Web 定；那边还多一个 `vibench:other-host`（`push-notice.ts:68`），本文没有。搬过来，server-api 删 |
| 重复 | `kb/docs/web/login-and-push.md:30`“15 分钟内有效，只能用一次（HH:MM 前）” | `apps/web/DESIGN.md:618`“15 分钟内有效，只能用一次（HH:MM 前）” | 文案和组成在 DESIGN.md，本文留「15 分钟、一次性、当作密码对待」 |

- **改写后的提纲**（拆成两份）：
  - `login.md`：
    1. 开头：给想知道怎么登录 Vibench、通行密钥有什么限制、什么时候要再验一次的人。
    2. 两种入口两种登录：本机入口用密码，托管页面用通行密钥；登录方式由 Server 按入口说；托管页面连不上时登录页说什么。
    3. 通行密钥和一个 RP：别的主机的钥匙会出现在系统的选择器里；什么时候让浏览器忘掉一把钥匙，配对时为什么不忘。
    4. 失败怎么归类：取消、不支持、页面上的错误、登录失效。
    5. 敏感操作前的补验：哪些操作、时间窗口、重发前都要用户点一下、取消时什么都不改。
    6. 账号页：通行密钥列表（不能再用的、删最后一把能用的）、连接新设备的链接。
    7. 退出登录：本机做什么；托管的见 hosted.md。
    8. 相关代码与规格。
  - `notifications.md`：
    1. 开头：给想知道 Vibench 怎么提醒人、通知里显示什么的人。
    2. 两条通道：页面开着时是标签页标题和系统通知（从 workbench.md 搬来：只在后台或没焦点时弹，每次等待只通知一次）；页面关着时是 Web Push。
    3. 开启：四种状态；必须在点按里；iPhone 要先添加到主屏幕。
    4. 以 Server 的列表为准：对账的几种情况，以及为什么不在启动时自动重订。
    5. 通知里显示什么：属于这台主机、版本一致、开着才显示内容，否则只说有新的待处理事项；点开后入口再核对一次。
    6. service worker：只做通知和托管下载，不缓存；主屏幕 App 的名字和图标。
    7. 相关代码与规格。

### hosted.md

- **读者和问题**：开头列了六个问题。这份真正的主题是「怎么在不信任中转、也不完全信任主机内容的前提下工作」，大半条目都是这个安全模型推出来的，建议用一张信任模型表开头。
- **命名**：好。
- **细节层级**：
  - 这几处主要是单文件细节：
    - `:19` 构建的环境变量和校验规则；
    - `:20` `WEB_BUILD`；
    - `:22` CSP meta、主题脚本挪成文件、许可证怎么收集；
    - `:30` runtime 的启动参数；
    - `:36` 位图类型按文件头定、SVG 缩略图画成 PNG、下载登记 id 和 MessagePort；
    - `:37` zod；
    - `:47`–`:50`「代码在哪」的逐个文件清单。
  - 要保留并改写成概念的：
    - 入口的顺序（先清掉地址里的配对链接、补做没完成的断开、没配对去「连接你的 Mac」、有配对才加载应用），以及原因：原链接不留在地址栏和历史里，没配对时不发任何请求；
    - 版本由加密发现回答；
    - 送达语义：没发出可以再发，发出后结果未知的写操作不自动重发；
    - 一条隧道一个登录；
    - 凭据只在连接自己的 cookie jar 里；
    - 多个标签页怎么同步；
    - 连接状态什么时候整页、什么时候顶部提示；
    - 长时间不在线为什么分不出主机是否还在中转里；
    - 产物为什么不让页面元素指向主机、预览的类型白名单和限额、PDF 为什么只能下载、下载为什么经 service worker 按 credit 流式传；
    - 断开和退出登录的区别、各自的步骤顺序和原因。
- **重复与矛盾**：

| 类型 | 本文 | 对方 | 处理 |
|---|---|---|---|
| 不符 | `kb/docs/web/hosted.md:44`“不然之前泄露的 cookie 要用到 180 天到期” | `kb/docs/server-api.md:254`“设备通道的通行密钥登录 30 天”；`apps/server/src/config.ts:70` 是 `VIBENCH_PASSKEY_LOGIN_TTL_DAYS: integer(30)` | 改成 30 天，或者不写天数，只说「要等到期」 |
| 不符 | `kb/docs/web/hosted.md:13`“业务页面的规则见 `apps/web/AGENTS.md` 和同目录的其他文档” | AGENTS.md 精简后只剩跨模块的规则 | 改成「见 `kb/docs/web/` 的其他文档」 |
| 重复 | `kb/docs/web/hosted.md:33`“一条隧道一生只对应一个登录” | `kb/docs/server-api.md:63`“一条通道一生只绑定一个登录” | 本文缩成一句加指针，留「所以 401 时换隧道」 |
| 缺 | `kb/docs/web/hosted.md:35`“还没连上过时，挡住页面的状态是整页” | `kb/docs/storybook.md:218`“三秒内只有加载” | 「前三秒只显示加载」是用户看得到的行为，补进本文 |
| 重复 | `kb/docs/web/hosted.md:24`“`pnpm dev:hosted`（端口 4623，没有 `/api` 代理）改托管壳” | `apps/web/AGENTS.md:13`“改托管壳用 `pnpm dev:hosted`” | 删本文的 |

- **改写后的提纲**：
  1. 开头：给想知道托管 Web 怎么在不信任中转和主机内容的前提下工作的人。
  2. 信任模型：静态站、中转、主机、浏览器存储各信什么、不信什么（一张表），以及由此推出的四条规则：只经隧道，钉住主机公钥，主机的内容不进本站的源，凭据不进 `document.cookie`。
  3. 构建产物：和本机构建的区别（构建时写死网址和中转、只读进程环境、严格 CSP、`build.json` 里每个文件的哈希），以及原因；探测页是做什么的。
  4. 从打开页面到业务页面：入口的顺序和原因；配对（链接严格读取，先核对公钥和版本再交 token，注册或用已有的钥匙登录，一个事务写下配对和登录）。
  5. 隧道里的请求：版本由加密发现回答；没发出和结果未知；一条隧道一个登录；cookie 只在连接自己的 jar 里；多个标签页。
  6. 连接状态：前三秒只显示加载；整页还是顶部提示；身份验证失败；退避；长时间不在线。
  7. 产物的预览和下载：为什么不让元素指向主机；预览的类型和限额；PDF 只能下载；下载经 service worker。
  8. 断开这台主机和退出登录：各做什么、顺序和原因、清不掉时怎么办。
  9. 相关代码、规格和安全审阅。

## 名字抽查

先用脚本把七份里反引号中的名字都过了一遍：文件路径查存不存在，标识符在 `apps/web`、`packages` 和 `apps/server/src` 里搜。再核对所有「`文件` 的 `名字`」这种说法，看名字是不是真在那个文件里。共 70 对，全部对得上。粗查找不到的 7 个都是误报：

- `preventScrollReset` 是 react-router 的参数，现在代码里没有地方用，文档写的是「以后要用时怎么做」；
- `magick` 是 `apps/web/icons/icon.svg` 注释里的命令；
- `webworker` 在 `tsconfig.sw.json` 里；
- `probe.webmanifest`、`third-party-licenses.md`、`build.json` 是构建产物，由 `vite.config.ts` 和 `build/web-build.ts` 生成；
- `test/tunnel-*.test.ts` 是通配，对应 8 个文件。

每份另列 5 个以上抽查结果：

| 文档 | 抽查的名字（都在） | 抽查的数字（都对） |
|---|---|---|
| data | `lib/timeline.ts` 的 `prependOlder`、`endsBlock`；`lib/turns.ts` 的 `turnNumbers`、`NOT_CONTENT`；`lib/mutation-keys.ts` 的 `sessionAnswer`；`lib/question.ts` 的 `checkAnswer`；`app/use-reload-draft.ts` 的 `useReloadDraft`；`app/runtime.ts` 的 `versionControl` | — |
| workbench | `WorkbenchPage.tsx` 的 `OpeningPanel`；`use-issue-frame.ts` 的 `useIssueFrame`；`lib/issue-header.ts` 的 `headerActions`；`workbench-story-kit.ts` 的 `findIssueHeader`、`findSessionList`；`lib/session-summary.ts` 的 `splitFrontmatter`；`RequestMarker.tsx` 的 `PaneRequest` | `vibench.workbench.layout.v1`（`workbench-layout.ts:30`）；30 秒（`use-now.ts:4`）；960 和 800 像素（`PlanReview.tsx:36`、`:39`）；100 页（`use-locate.ts:28`）；1.5 秒（`LIT_MS`）；300 毫秒（`use-review-draft.ts:14`） |
| acceptance | `lib/follow-ups.ts` 的 `followUpForm`、`requestOf`；`lib/agent-picker.ts` 的 `defaultExecution`；`IssueFormPage.tsx` 的 `StartedSettings`；`lib/acceptance.ts` 的 `reviewOf`、`fileStanding`；`ArtifactViewer.tsx` 的 `ArtifactList` | 1 MB（`TEXT_LIMIT`） |
| pages | `storybook/viewport.ts` 的 `expectPageTitle`；`lib/devices.ts` 的 `pairedDevice`；`lib/placement.ts` 的 `startDeviceId`；`desk-notice.tsx` 的 `dirtyNotice`；`lib/claude-runtime.ts` 的 `diffOverride`；`lib/agent-picker.ts` 的 `agentLine` | 12rem（`app-header.tsx:169`）；最近 8 条（`RECENT_LIMIT`）；1 秒（`sync.ts:203`）；5 秒（`AddDeviceSheet.tsx:20`）；`vibench.theme.v1` |
| prompts | `lib/prompts.ts` 的 `PROMPT_GROUPS`、`checkPrompt`；`PromptRow.tsx` 的 `ListRow`；`SessionTemplates.tsx` 的 `TemplateList`；`lib/side-agent.ts` 的 `directoryDevice`；`app/queries.ts` 的 `saveFollowUpAgentSettings` | — |
| login-and-push | `connection-notice.ts` 的 `loginWait`；`app/runtime.ts` 的 `webauthn`；`lib/passkey.ts` 的 `forgetUnknownPasskey`；`pairing/host-status.ts` 的 `linkMaker`；`tunnel/store.ts` 的 `noticeOwner`；`lib/notice-intent.ts` 的 `clickEntry`；`vite.config.ts` 的 `serviceWorker` | 4 分钟重取选项（`VerifySheet.tsx:14`） |
| hosted | `lib/web-build.ts` 的 `WEB_BUILD`；`pairing/offer.ts` 的 `offerInAddress`；`tunnel/disconnect.ts` 的 `finishPendingDisconnect`；`tunnel/connection.ts` 的 `HARMLESS_POSTS`；`tunnel/preview.ts` 的 `PreviewLoader`；`connection-notice.ts` 的 `refusalReason`、`logoutOutcome` | 1/2/4/8/16/30 秒退避（`connection.ts:111`）；两分钟（`LONG_OFFLINE_MS`）；10 MB 和 2000 万像素（`preview.ts:19`–`20`） |

**索引**：`apps/web/AGENTS.md:75`–`81` 七份都有条目，查阅时机和内容对得上。只有 `data.md` 的条目没提它现在还装着的会话操作、等额度和用户写的内容，这几节按建议会移走，届时正好对上。根目录 `AGENTS.md` 对整个目录只有一句，列的七个主题里「其他页面」就是 pages.md。

名字都还在，是因为这批文档今天才从 AGENTS.md 搬出来。它们最先坏的不会是名字，而是说法。上面 13 处不符里有 9 处是后来的改动没跟上：Code Review 接力 3 处、Issue 页重做 2 处、Claude 运行方式 1 处、通行密钥登录改成 30 天 1 处、AGENTS.md 精简 1 处、托管页面的产物 1 处。

## 动作清单

按文档列出。「去 X」指方案 A 的新文档；选方案 B 时，同样的内容留在原文档里。

**data.md**

1. 开头改成一个问题。
2. 「会话、按钮和启动的结果」整节去 workbench.md「会话的操作」。`:29` 的灯色和面板位置删掉，留「等额度不是故障」和「说法只有一处算」。
3. 「用户写的内容」缩成两句业务规则，去 workbench.md「草稿、启动和设置」，其余指向根目录 AGENTS.md:34 和 agent-messages.md。
4. 回合号三条子项（`:19`–`:22`）合成一段概念说明。Web、Server、假 Server 三处同步的约束只留一处：建议留在 `apps/web/AGENTS.md:43`，data.md 只说「三处用同一套规则」。server-api.md:1404–1408 讲 Web 怎么编号的部分也搬过来。
5. 接口版本：删请求头名、错误信封的状态码、推送 ready 的握手（`:41`–`:42`，移到 `version-gate.ts`、`stream.ts` 的注释，已有的话直接删）。留下什么时候查、不一致时页面怎样、本机和托管怎么刷新。
6. 草稿交接：删 key 名和 hook，「哪些带、哪些不带」改成表；删「新加一种草稿就登记…」（AGENTS.md:53、storybook.md:212 已有）。
7. `:30` 补上接力也会另起会话；删 `handoverNote` 的例子。
8. 把 server-api.md:2000 起的重连补拉搬进「时间线」。
9. 规格指针挪到文末。

**workbench.md**

1. 开头改成一个问题。
2. 删整条 `:27`（复用组件的可选参数）。`:17`、`:25`、`:29`、`:33`、`:40`、`:43`、`:49`、`:50`、`:58` 只留行为（单文件细节见上面逐篇说明，注释里已有的直接删）。
3. 写给写故事的人的（`:39`、`:40` 的辅助函数和 `data-issue-header`，`:41`、`:43` 的 region 名）去 storybook.md。AGENTS.md:71 已有 region 名。
4. 视觉规格（`:21`、`:41`、`:43`、`:49`）删掉，DESIGN.md 已有。删 `:41`“别处不用”。
5. 收下 data.md 的会话操作，和 `:44`–`:45` 合成「会话的操作」一节。打断确认、startError 这两条规则在这里写一次，合并、执行 plan 指过来。
6. 新增「草稿、启动和设置」一节（`:24` 加上 data.md 和 acceptance.md 搬来的部分）。
7. `:35` 的系统通知去 notifications.md，标签页标题留下。
8. 把 server-api.md:2014 的会话头部显示规则（配置快照和观测到的模型）搬进「Session 栏」。
9. 去掉历史痕迹：`:18`、`:23`、`:27`、`:44`「旧 Server」、`:51`「M2 PRD」、`:33` 的 session 指针。

**acceptance.md → follow-ups.md**

1. 改名，同时改 `apps/web/AGENTS.md`「文档」一节。根目录 AGENTS.md 那句里的「验收显示」改成「接力」。
2. `:12` 的指针改成 server-api「接力与 Agent 验收」。
3. `:16` 拆开：开关和默认留下；跟随项、执行行的默认、请求体去 agent-config.md（请求体的「八项」和 effort 的写法是 `follow-ups.ts` 的单文件细节）。设置页补上 Claude 运行方式；「已结束的不能改」改成「Web 不给入口」，或者等用户定本意。
4. `:24`–`:25` 自我验收改成「接力最后一环的会话自己验收」，并照代码改「别的会话都没有这一块」。
5. 删 `:29`、`:41` 的「手机页的交接处写…」。
6. `:24` 结论标的颜色和形状删掉，DESIGN.md 已有。
7. `:37` 写明讲的是本机页面，托管的指向 hosted.md；`api.artifactFileUrl` 那句限定为本机。
8. `:41`「文案」里的 origin 部分指向 agent-messages.md，只留界面上的说法。
9. `:29`、`:33` 重读的时机（300 毫秒、`touch*`）移到 `sync.ts` 注释。正文留「批次不推送，交上、作废时重读，以及原因」。

**pages.md → home-and-projects.md、devices-and-worktrees.md、agent-config.md**

1. 按上面的提纲拆分。
2. `:18` 删参数签名和 Crumb 的拼法。视觉规则 DESIGN.md「Navigation」已有，不变量 AGENTS.md:65 已有，只留页面之间怎么走。`expectPageTitle` 那句去 storybook.md。
3. `:20`、`:21` 各留一句行为；`:22` 删。
4. `:29`、`:43` 的「旧 Server」删掉（见「顺带发现」6）。
5. `:51` 删「（A18）」「和原来一样」；补上 worktree Issue 只能在主设备上运行。
6. `:72` 拆成 agent-config.md 的第 2–4 节；「只有一处」限定范围。
7. `:66`–`:67` 的打断确认和 startError 指向 workbench.md「会话的操作」。
8. 设备几节保留业务规则，`:39` 的缓存细节移到 `sync.ts` 注释。

**prompts.md**

1. `:15`–`:18` 删路由、组件名和 hook，留行为。
2. `:22` 改成一张七个提示词的表，正文规则指向 agent-messages.md。
3. 「附带设置」去 agent-config.md，这里留一句指针，三个原因跟着搬过去。
4. `:35` 删错误码。

**login-and-push.md → login.md、notifications.md**

1. 按上面的提纲拆分。
2. `:20`、`:35` 里写给故事的句子删掉，storybook.md 已有，而且更全。
3. `:35` 的指针改成「Web Push 通知」。
4. `:30` 二维码的颜色（DESIGN.md:622）、`:31` 菜单里用户名那一行、`:46` manifest 和图标、`:49`–`:50` 构建和类型检查都删掉：单文件的进注释，开发的在 AGENTS.md。
5. `:48` 留「什么时候显示内容」的规则，信封和 `Notification.data` 的结构移到 `sw/handlers.ts` 注释；把 server-api.md:218 的 tag 规则（包括 `vibench:other-host`）搬过来。
6. 收下 workbench.md 的系统通知。
7. `:19`「决定 41」、`:22`「C-O1」、`:26`「B-O1」改成文字原因，链接放到文末。

**hosted.md**

1. 开头改成信任模型。
2. `:13` 的指针改成 `kb/docs/web/`。
3. `:44` 的 180 天改成 30 天。
4. `:19`、`:24` 的命令删掉（AGENTS.md:13），留「构建时写死网址和中转、只读进程环境」和原因。
5. `:21` 留入口顺序，静态引入的规则删掉（AGENTS.md:57）。`:30` 的 runtime 启动方式删掉（AGENTS.md:58），`:37` 删掉（AGENTS.md:61）。
6. `:36` 留规则和原因，指向两份 session 记录的句子删掉；位图类型、SVG 缩略图、下载登记这几处细节进注释。
7. 补上「连接前三秒只显示加载」（storybook.md:218）。
8. 安全审阅的条号、C-O*、PRD 功能 4、总 plan 风险 2 改成文字原因，链接集中到文末。
9. 「代码在哪」缩成目录级的指针。

**apps/web/AGENTS.md**

- 「文档」一节按最终分法改。方案 A 是 10 行，各写查阅时机。

## 顺带发现

范围以外，没有修改。

1. **server-api.md 里有一批讲 Web 行为的段落，已经有两处漂移。**
   - 漂移一：`kb/docs/server-api.md:380`“执行 Plan 弹窗优先选最近使用的 preset，没有时沿用规划快照。”和代码不符：`ExecutePlanDialog.tsx:42` 用 Issue 的执行配置。
   - 漂移二：`kb/docs/server-api.md:446`“客户端在 Issue 的类别或状态变化后让项目列表重新读取。”比代码窄：`sync.ts` 遇到新 Issue、结束、搁置也会让项目列表重读。
   - 其余是重复，前面各表里已列出，包括 :25、:218、:290、:333、:362、:379、:444、:822、:872、:884、:1022、:1121、:1376、:1404–1408、:1576、:2000–2004、:2014、:2034、:2052、:2070、:2074、:2080、:2094。还有几处只在 server-api、web 文档里没有的界面说明：:1141 context 占用显示在哪、:1295 额度时的按钮、:1425 和 :1431 时间线条目怎么画、:1289 代发说明可以展开原文。
   - 改写 web 文档时，建议把这些段落一并搬过来，server-api 只留接口和 Server 的规则。
2. **server-api.md 的几处清单停在 Code Review 加进来之前**，以 `packages/http` 为准：
   - `:980` 的 `source` 缺 `'review'`，Session 接口也缺 `review` 字段；
   - `:1425`、`:1745` 的 origin 清单缺 `review`；
   - `:838` 的活动表缺 `review_requested`、`review_submitted` 和取消原因 `settings_changed`；
   - `:1785`–`:1786` 的 `PromptView` 缺 `'review'`，和同一节 `:1774` 的七项对不上；
   - `:984`、`:1067` 说 `Session.acceptance`「别的会话为 null」，但 Server 不看 source，有提交就给值；`packages/http/src/sessions.ts` 这个字段的注释同样过时。
3. **storybook.md 有几段跟不上代码**：
   - `:226` 还是自我验收时期的「会话与 Agent」（「完成后自动验收」默认关着），点名的 `AcceptanceFresh` 等七个故事都不存在，还列着已删的「添加通行密钥」；
   - `:235` 的 `NoSummaryOnPhone` 实际叫 `SessionNoSummaryOnPhone`，同一行既说 Issue 信息不能折叠、又说折起；
   - `:237` 用 `expectPageTitle` 的页面多写了 Issue，漏了提示词和会话模板；
   - `:239` 还在写交接处的那句话、会话栏的 Tab、折起的旧会话，`source` 只列三种（代码有五种）。
   - 另外有几条 Web 的业务规则只写在 storybook.md：`:174` worktree Issue 锁在主设备、`:176` 启动失败的说法、`:156` 活动回读 500ms 节流、`:212` 构建号写前 12 位、`:218` 连接前三秒只显示加载。
4. **DESIGN.md 跟不上手机 Issue 页改用 Issue 栏之后的样子，也不区分托管页面**：
   - `:627` 额度框有标题和 Hourglass，现在的 `UsageLimitPanel` 没有；
   - `:586`–`:587` 的 worktree 卡片和 `:582` 的交付卡都是手机旧页面的样子；
   - `:459` 说 Issue 页也用 `phoneTitle`，实际没有；
   - `:460` 菜单漏了 Agents；
   - `:542` 写「PDF opens in a new tab」，托管页面只能下载；
   - `:309`「Nowhere else」漏了首页；
   - `:544`「two fifths」，代码是 45%；
   - `:533` 的区块顺序漏了 Code Review 记录。
5. **PRODUCT.md 是 M1 的快照**：
   - `:13` 说经自己的 Tailscale 或 Cloudflare Tunnel 访问，现在是托管 Web 经中转；
   - `:31` 说项目列表是首页；
   - `:36` 说提问不能回答；
   - `:37` 说不建 worktree。
6. **版本闸门下的「旧 Server」兜底**（推测，需要确认）：
   - 根目录 AGENTS.md 说版本不一致时 Web 停用、不做向后兼容；
   - 但 `packages/http/src/common.ts` 里 `autoUpdate?`、`agents?`、`categoryCounts?`、`lastActivityAt?` 还是可选的，`lib/devices.ts:55` 还有 `autoUpdate === undefined` 的分支，pages.md 和 workbench.md 也照着写了「旧 Server 没有」；
   - 按规则这些分支到不了。我没有查 Storybook 的假数据是不是靠它们省字段。
7. **`lib/plan-review.ts:339` 的 `handoverNote` 只有测试在用**，可能是 Issue 页重做后留下的死代码。
8. **已结束 Issue 的设置，Web 和 Server 不一致**：Server 允许 PATCH（server-api.md:467，`issues.ts` 的 `update` 不查是否已结束）；Web 只是不给「修改」入口（`IssueMeta.tsx:143`），直接打开编辑地址仍是设置页（`IssueFormPage.tsx:76`）。哪边是本意要定。
9. **`WorktreeCard` 不传 `bare` 的样子没有页面在用**：唯一的调用是 `IssueColumn.tsx:113`，带 `bare`。DESIGN.md:587 还在描述那个样子。
