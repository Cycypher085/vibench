---
created: 2026-12-14
tags:
  - coordinator
  - mobile
  - web
---

# Coordinator 手机走查发现的问题：修复和补缺

## PRD

### 背景

2026-12-14 用户用 iPhone 主屏幕上的 Vibench App，对着 live 把 Coordinator 手机版走了一遍，记下 9 条缺陷和几处要核对设计意图的地方。逐项分析后，和用户一条一条定了处理方式（当天的讨论，九项决定）。

走查用的 live 是构建 `367e426c`，早于当天的几处修复，但这 9 条在仓库最新的代码（`ef135f30`）上都还在，发布不会顺带修好任何一条。

9 条按用户受到的影响分成三类：

| 走查编号 | 用户遇到的问题 | 归到哪一期 |
|---|---|---|
| A8 | 手机上给输入框加一张图，输入框被挤到只剩三分之一宽，几乎没法打字 | 第 1 期 |
| A3 | 「＋ 添加附件」比输入框和发送按钮低一截 | 第 1 期 |
| A4 | 和 Worker 直接谈时，输入框上方的提示折成两行，和「交回 Router」挤在一起 | 第 1 期 |
| A5 | Worker 现场半屏盖在 Thread 上，白底盖白底，看不出边界 | 第 1 期 |
| A6 | 从 Workers 列表进一个 Worker，点 X 回到列表，再返回一次才回到 Thread | 第 1 期 |
| A7 | Flag 卡片上的「查看 Worker」打开整张 Workers 列表，Worker 都已归档时只看到一行折着的「已归档」 | 第 1 期 |
| A1 | 「Router 换了一条会话」这一行画在新会话那批回复的下面，看不出这批话是新会话做的 | 第 2 期 |
| A2 | 点了「换一条 Router 会话」，关掉菜单后页面上看不出要求还在不在 | 第 2 期 |
| A9 | 在电脑上读过的 Router 回复，手机首页还一直列在「等你处理」里 | 第 3 期 |

### 目标

- 手机上发图、和 Worker 直接谈、进出 Worker 现场这几件事顺手，不再被布局挡住。
- 换 Router 会话这件事，从提出要求到真的换了，在 Thread 上看得到、顺序对。
- 在电脑上读过的回复，手机上不再当成没读。

### 分期

三期各自实现、各自验证、可以各自发布。

| 期 | spec | 做什么 | 用户看到的变化在哪 |
|---|---|---|---|
| 1 | [手机输入行和 Worker 现场](phone-input-and-worker-panel.md) | A3、A4、A5、A6、A7、A8 | 只在手机布局 |
| 2 | [Thread 上的换会话](router-switch-on-thread.md) | A1、A2 | 桌面和手机的 Thread |
| 3 | [桌面写已读位置](desktop-read-position.md) | A9 | 手机首页的「等你处理」 |

**第 3 期的 spec 要用户先确认再动手**（用户 2026-12-14 定的：先出一页方案，点头再做）。要确认的两点标在那份 spec 的「风险与待定」里。

### 确认过有意、不改的

走查里问到、核对后确认是设计如此的，写在这里免得以后当成缺陷：

- 首页某一行的「等你 N」只数要你动手的事（开着的 Question 组、挡路的 Flag），不含「Router 已回复」。首页顶上的「等你处理」总数才加上没读的回复。
- 「Router 已回复」这条待办要等事情停下来才生成（这一批有实质内容、Router 有话、没有没做完的 Task、没有球在别处），并且排在所有要动手的事后面。首页标题里不另外写明其中几条是回复。
- 推送「Router 回复了你」在回了你的话时就发，不要求事情停下，所以会收到通知而首页没有对应的待办。
- 输入框里的 `![[文件名]]` 是附件的占位符，用来把图放在一句话的某个位置，保留。

### 不做的事

- Worker 现场后面不加压暗的遮罩，顶上不加拖动把手（现场没有拖动手势，画把手是假的示意）。
- 手机上不改成「选了文件不往文字里插占位符」。
- 不给 Flag 加「和哪个 Worker 有关」这一项数据（要改 Router 的工具和提示文字，另排）。
- advisor 的换会话要求不往 Thread 写记录（它的会话头部已经有常驻说明）。
- 不把「只给用户看」的 Thread 记录对 Agent 的工具隐藏。
- 桌面的「上次看到这里」分界线、打开时停在上次的位置、通知点开落到那条回复：是不是放进第 3 期，等用户确认那份 spec 时定。
- 不给已读位置加推送：电脑上读过以后，手机回到前台时跟上，一直开在前台的最多晚 30 秒。
- 复杂流程不放到 iPhone 真机上测（见「验收标准」）。

### 验收标准

- 三期各自的验收标准全部通过（在各自的 spec 里）。
- 功能流程在电脑 Chrome 的手机宽度（390×844，窄的再看一次 360）和 Storybook 里验，不上真机。
- 发布之后在 iPhone 主屏幕 App 上只走下面的基本项，都通过：
  1. Router 输入框：用中文输入法打一句，键盘弹起时输入框和发送按钮都看得见；点「＋」从相册选一张图，缩略图出现在输入行上面，输入框没有变窄；发出去，Router 读得到这张图。
  2. 从顶部的 Worker 条进一个 Worker：现场的上边缘和后面的 Thread 分得开；对它发一句中文，收起键盘；点 X 回到工作屏。
  3. 点「全部 Worker」，再点一个 Worker，左缘右滑一次回到列表，再右滑一次回到工作屏；再进一次，点 X 直接回到工作屏。
  4. 从一道题打开全屏材料，左缘右滑退一层：回到原题，已选的选项还在。把 App 切到后台再切回来，停在原来的画面。

## Tech Design

### 方案

- **三期按「改哪里、要不要改接口」分**。第 1 期和第 3 期只改 Web，不改接口，任何时候都能发布。第 2 期里 A1 只改 Web 的排序规则；A2 要往 Thread 写一种新记录，跨 Coordinator 包、HTTP 契约、Server 和 Web，接口版本从 111 加到 113（实施时 112 已被占用），Web 和 Server 要一起发布。
- **顺序**：第 1 期和第 2 期互不依赖，可以并行（第 1 期只读 `lib/coordinator-thread.ts` 里认 Worker 名字的规则，不改它；第 2 期改同一个文件的排序和文字）。第 2 期内 A1 先做先提交，不等 A2。第 3 期等用户确认 spec 后再做，和前两期不碰同一处逻辑。
- **分工**（按用户 2026-12-08 的分工和 12-10 的调整）：第 1、3 期和第 2 期的 A1 是前端，Claude 默认模型；第 2 期的 A2 是后端核心，Claude 默认模型；代码审阅 Astra；验证 Codex，对着真实 claude 的走查用 Sonnet。派发前按当时的额度情况确认。
- **验证方式**（用户 2026-12-14 定的规则）：手机真机只测基本可用和手机特有的细节（输入法、键盘遮挡、左缘返回、安全区、主屏幕 App 的行为、推送）；复杂的功能流程用电脑 Chrome 模拟手机宽度测。

### 数据变动

只有第 2 期：Thread 多一种系统记录 `switch_requested`（内容是 JSON，不加表、不加列、不用迁移）。见 [Thread 上的换会话](router-switch-on-thread.md)。

### 接口变动

只有第 2 期：HTTP 的 Thread 记录类型多一个成员，`API_VERSION` 111 → 113（实施时 112 已被占用）。第 1、3 期不改接口。

### 风险与待定

- **第 3 期等用户确认**：「人在」的判定和这一期的范围两处，见那份 spec。
- **发布会结束 live 上的会话**：`./deploy_all.sh` 之前先问用户。第 2 期的 A2 改了接口版本，不能只发 Web。
- **电脑 Chrome 验不了的**：iOS 的键盘、安全区和相册选图。留给发布后的 iPhone 基本项；相册选图拿到 HEIC 时没有缩略图是已知的（KI-99），不算这次的问题。
- **走查没测到的一项不用补测**：Router 停止 → 再试 → 恢复，2026-12-12 已在隔离环境对真实 claude 验过，`pages/CoordinatorMobileFlow.stories.tsx` 的 `Recovery` 每次都跑。以后改了这一段要重测时的做法写在下面「测试与验证」。

> 以上是用户确认过的决定，实现时要偏离先问用户；用户不在场就选最保守的做法继续，交付时第一条汇报。以下是实现细节，可以按实际调整，改的地方写一句原因。

### 现状

各期相关的代码现状写在各自的 spec 里。走查时的四张截图在 [`screenshots/`](screenshots/)：

| 截图 | 看什么 |
|---|---|
| [`worker-input-image-draft.png`](screenshots/worker-input-image-draft.png) | A8：加图后输入框被挤窄，占位符折成三行，缩略图贴着屏幕下沿 |
| [`worker-talk-line.png`](screenshots/worker-talk-line.png) | A4：直接谈的提示折两行；A3：Worker 输入框的「＋ 添加附件」偏低 |
| [`worker-panel-edge.png`](screenshots/worker-panel-edge.png) | A5：Worker 现场的上边缘 |
| [`router-input-and-flag-card.png`](screenshots/router-input-and-flag-card.png) | A3：Router 输入框的「＋ 添加附件」偏低；A7：Flag 卡片上的「查看 Worker」 |

当天的逐项分析（原因、依据、讨论里没选的做法）在 `tmp/2026-12-14-known-issues/ki-p4-triage/analysis.md`，不进版本库；实现需要的结论都已经写进这三份 spec。

### 实施步骤

- [x] 第 1 期：[手机输入行和 Worker 现场](phone-input-and-worker-panel.md)（`186f5e14`、返工 `4f2fc40f`）
- [x] 第 2 期：[Thread 上的换会话](router-switch-on-thread.md)（A1 `a404cfbb`；A2 `e13f8ed1`…`04bb2524`；审阅返工 `47fe62c7`；W4 对真实 claude 6 项通过。接口版本实际是 113：112 已被 `ab0ec2ca` 用掉）
- [x] 用户确认第 3 期的 spec（2026-12-15，按原样）
- [x] 第 3 期：[桌面写已读位置](desktop-read-position.md)（`9fb5883b`、审阅返工 `128a24f6`；两窗口手动验收 1–6、8 通过）
- [x] 发布（2026-12-15：第 1、2 期 `47fe62c7`，第 3 期 `128a24f6`，live 和托管 Web，`--skip-relay`）；**发布后 iPhone 基本项还没走**，见 `kb/next-up.md`；发布后走「验收标准」里的 iPhone 基本项，结果记进当次发布的会话记录，不符的记进 `kb/known-issues.md`
- [x] 收尾：删掉 `kb/known-issues.md` 的 KI-165 里指向这份 plan 的那一条（已删）；`kb/next-up.md` 里「修复」那条已删，「发布后在 iPhone 上走基本项」那条留到真机走完

### 各期都要更新的文档

- `kb/docs/web/data.md`「Coordinator 页面」：三期各改自己那几句（第 1 期 X 和 Flag 卡片的落点，第 2 期没有，第 3 期阅读位置和已读同步）。
- `kb/docs/glossary.md`：新出现或改了的界面文字（第 1 期的按钮名，第 2 期的新记录）。
- 各期的会话记录写在 私有会话归档，偏离 plan 的地方记在那里。

### 测试与验证

- 每期收尾在根目录跑一次 `pnpm test --changed` 和 `pnpm typecheck`，按结尾打印的核对项逐项核对；改了 Coordinator 手机页面的再跑 `apps/web` 里的 `STORIES=CoordinatorMobile pnpm test:stories`。各期自己的测试在 spec 里。
- 界面改动在 Storybook 或 Chrome 390 宽下截图，放进当次任务的 `tmp/<日期>-<任务>/screenshots/`，交付时给出路径。
- **以后要重测「Router 停止 → 再试 → 恢复」时的最小做法**（隔离环境，不碰 dev 和 live；这次不用做）：
  1. 在 `apps/e2e` 里 `pnpm stack up`，建一个 Router 模式是 `in-project` 的 Coordinator（这个模式的 Router 有 Bash）。
  2. 对 Router 说：前台连着跑 5 次 `sleep 20`，跑完回复一句固定的话。
  3. `pnpm coordinator-bench show <ID>` 读 `router.session.id`，`pnpm stack agent kill <会话 ID>` 结束它（只对这次 stack 登记过的进程组发信号）。自动重试会开新会话，再读、再结束，一共三次，直到 `show` 里 `needsUser` 和 `reason.final` 都是真。
  4. 电脑 Chrome 开 390 宽，点「重试」或「换一条会话再试」，页面出现「Router 已恢复」；`show` 里这一批最后一次尝试是 `replied`。
  5. `pnpm stack down`。命令说明在 `kb/docs/stack.md`，相近的现成步骤是 `kb/docs/verification-steps.md` 的 W3、W4。
