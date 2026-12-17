---
created: 2026-11-06
tags:
  - review
  - hosted
  - offline
  - service-worker
---

# a94415a7：托管 Web 离线外壳发布前独立审查

**结论：修完下面两条 P2 再发布。** 验收标准 5 的两个分支在真实浏览器和独立 hosted stack 中通过；另外确认了 CSS 短暂失败会卡住首屏，以及中断安装的残留缓存会导致上一代页面丢失代码块。没有发现 P0/P1。未改产品代码、依赖或部署状态。

- 审查者：Codex 独立审查。
- 被审提交：`a94415a73c269a12403c46955ecbc1cdc34a529e`。
- 执行 checkout：master，开始时为 `133fa8a9`；`apps/web` 与被审提交没有差异。已有 `kb/todo.md` 改动和未跟踪的其他笔记未纳入本次提交。
- 已读 brief、plan、开发总结、Web/e2e 的 AGENTS，以及 hosted、stack、acceptance 的相关说明；检查了 worker、页面更新协议与状态、版本闸门、草稿交接、入口、构建变换及相关测试。
- 本地证据归档：`tmp/2026-11-06-hosted-offline-shell-review/`，下文证据名均相对此目录。临时登录信息、数据库、构建和日志只留在本地，不提交。

## 发现（按影响排序）

### 1. P2：CSS 在入口运行前失败，会永久等待已经错过的事件

**位置：`apps/web/src/hosted/stylesheet.ts:24`**，关联 `apps/web/src/hosted/main.tsx:51`、`:54`。

输入条件：首次打开或浏览器没有可用的外壳时，CSS 请求先失败，入口 JS 随后正常运行。`link.sheet` 为 null，但该 link 的 `error` 已经发过；此时再监听 `load/error` 不会得到结果，`release()` 的 Promise 永远不完成。托管入口的两条渲染路径都等待它，因此应用一直停在加载提示。网络恢复也不会自动恢复。

真实浏览器复现：

1. 新建独立 `agent-browser` session，在导航前用 `network route '**/*.css' --abort` 让本次 CSS 请求失败。
2. 打开 stack 的托管网址，入口 JS 正常运行，`document.readyState` 到达 `complete`，画面仍只有「正在加载…」。
3. 移除路由故障。此时 CSS 可返回 **200**，worker 已接管、整套外壳已缓存，原 link 仍为 `media="print"`、`sheet: false`；8 秒后的提示仍说「网络较慢，仍在加载」。
4. 手动刷新后立即进入「连接你的 Mac」。

开发总结已记录过“样式表在入口运行前失败”的限制，但把触发条件描述为静态站缺文件、发布已坏。本次确认**一次短暂网络失败也会触发**，部署文件正常、缓存后来齐全时仍然卡住。这直接影响本次要改善的弱网首次打开。

建议：显式处理入口运行前已失败的 link，例如在受控重试时先挂监听再发起新的样式请求，并给出可结束的错误/重试状态；不要把 `sheet === null` 一律当作还在下载。补真实构建的“CSS 先失败、JS 后运行、网络恢复”测试。

证据：`05-css-failure.png`、`05-css-failure.txt`、`05-css-failure-state.json`；刷新后的 `06-css-recovered.png`、`06-css-recovered.txt`。已实际查看截图。

### 2. P2：未完成的缓存会挤掉真正上一代的缓存

**位置：`apps/web/sw/shell.ts:100`**，尤其 `:103`；残留来源在 `:63`。

`install()` 在下载前就用最终名字创建缓存；worker 被直接结束时，不能指望失败分支执行删除。`prune()` 只看缓存前缀和创建顺序，把最后一个“其他缓存”当成应保留的一代，没有区分完整、激活过、安装中或中断残留。

具体状态与错误结果：

1. A 是当前已安装版本，页面仍打开；B 安装到一半被结束，留下部分 `vibench-shell-B`，A 继续服务。
2. 网站随后提供 C，C 完整安装。激活前的顺序为 `[A, B（半套）, C]`。
3. C 的 `prune()` 保留 B、C，删掉 A；实际上用户只经历了 A → C 这一次成功更新。
4. C 接管的 A 页面再加载自己的旧代码块时，A 缓存已消失；若静态站只留新构建则返回 404，断网则直接失败。它失去了计划明确要求保留的上一代页面能力。

这不是已接受的“隔了两代以上的旧页面”限制：B 从未安装完成或服务页面。另一个同源的新 worker 正在安装时，也可能被当前的清理逻辑优先于真正上一代保留。

复现使用真实 `OfflineShell` 实现和按 Cache Storage 创建顺序工作的内存替身，模拟浏览器结束安装后留下的状态；结果为 `[B（半套）, C]`，请求 A 的代码块得到 404。**没有声称实际在 iOS 上结束过 worker。** 当前测试只覆盖同名缓存重装，以及故意优先保留更新的安装缓存，没有覆盖此状态。

建议：记录完整安装/上一代激活的身份，清理与读取时不要把中断残留当作上一代；重装同名缓存的清理也应避免破坏仍在使用的完整缓存。补 A 活跃、B 中断、C 激活的回归测试。

证据：`reproduce-orphan-cache.ts`、`orphan-cache.log`；运行命令为 `mise exec -- node tmp/2026-11-06-hosted-offline-shell-review/reproduce-orphan-cache.ts`。

## 验收标准 5：实际走查

环境：`pnpm --dir apps/e2e stack up --hosted`，独立 `VIBENCH_STACK_STATE`；Node 24.18.0、Bun 1.4.2、Chromium 156.0.8078.80。主流程为 390×844、DPR 1、浅色，另留 1280×900 桌面结果图；CSS 故障为独立桌面 session。没有使用 dev/live 或线上中转，没有启动 Agent 任务。

初始托管构建 `stack`、API 12、隧道 1。用 stack 的 `encrypted-version --api 13` 重启本轮 Server；版本差异来自真实主机的加密通道，不是修改页面状态或伪造中转明文。新网页在仓库外用 `git archive a94415a7 apps/web tsconfig.base.json` 创建临时副本，复用既有版本测试钩子构建为 `review-next-api13`、API 13；不改 master 的版本号，构建后删除副本。只替换本轮临时静态目录。

| 步骤 | 页面上看到的 | 独立核对 | 结果与证据 |
|---|---|---|---|
| 先装好 API 12 外壳 | 登录页，没有误报新版本 | worker 已控制页面，缓存为 `vibench-shell-stack-5b5dc7a1b4ac` | 通过；`01-before-host-upgrade.png` |
| 主机升到 API 13，静态站仍无新版本 | 「网页还没有新版本」，列出网页 API 12 / 主机 API 13，提供「重新检查」 | `performance.timeOrigin` 仍为升级前的值；无自动刷新标记；没有文档刷新 | 通过；`02-no-newer-web.png/.txt`、`browser-events.jsonl`、`host-upgrade.log` |
| 换上 API 13 静态构建，点「重新检查」 | 「正在下载新版本」；当前页面留着 | 通过 CDP 对 worker 网络限速至 50,000 bytes/s、300ms 延迟，真实安装持续约 38 秒；不是用 DOM 造状态 | 通过；`03-downloading.png/.txt`、`slow-worker.jsonl` |
| 下载完成，不点刷新 | 自动进入新构建，版本提示消失 | 文档计数 1 → 2，只有一条自动刷新标记；Server 实际 API 13；新缓存的 76 个文件逐一 SHA-256 与新构建清单吻合 | 通过；`04-updated.png/.txt`、`04-updated-state.json`、`final-evidence.json` |
| 刷新后继续观察 | 提示不再出现，无重复刷新 | 后续采集的计数仍为 2，`timeOrigin` 不变；最终取证在首次刷新约 157 秒后 | 通过；`04-stable-after-update.json`、`final-evidence.json`、`04-updated-desktop.png/.txt` |

截图已用图像查看工具检查。主流程的动作、状态监听、worker 消息及文档加载记录在 `browser-events.jsonl`；复用脚本在 `browser-monitor.mjs`、`build-next.mjs`、`publish-next.mjs`、`slow-worker.mjs`、`final-evidence.mjs`。走查在已配对的登录页完成，**未登录业务页面、未实测消息草稿跨刷新**；草稿交接仅通过代码和定向测试核对。

## 其余审查结果与验证边界

- **预缓存与哈希**：正常拒绝路径等待并取消其他下载，再删本次缓存；成功路径核对 SHA-256 后才写入。构建号加清单摘要减少同名冲突，但不能据此认定中断场景“全有或全无”，发现 2 是例外。
- **请求范围**：同源 GET 的清单文件和 `/assets/` 查缓存；导航到首页、深链接、通知入口和 `/probe` 用本代 index；非 GET、跨源、主机路径、`sw.js`、`build.json`、许可证不进入外壳。下载仍先交原有 broker。缓存读取失败会使该 fetch 失败，没有看到额外的无穷等待分支；网络请求自身长期不结束仍可能拖住安装。下载和通知没有本轮重走实机。
- **更新与版本闸门**：提前监听和主动询问 worker 补足消息时序；首次同构建安装不报更新。只认可信主机版本；等待下载时不刷新，收到新构建后沿用 `reloadOnce` 和刷新标记。实测未发生循环刷新或下载完成后卡住。`flushDrafts` 仍在自动/手动刷新之前，失败会保留阻挡。
- **加载、主题与 CSP**：React 渲染前等待样式表，成功加载路径没有看到应用无样式的画面；错误路径见发现 1。主题脚本变 async 后，首帧可能先用系统主题、随后切到用户选择，这是开发总结已披露的时序风险，本轮没有做逐帧或 iPhone 验证。CSP 仍为 `script-src 'self'`，没有为了加载提示放行内联脚本或 eval。
- **本机/live**：从构建分支确认本机构建得到 `NO_SHELL`，不插入托管加载提示；原有本机构建检查结果见开发总结。本轮不访问或重启 live，也不将源码检查写成 live 实机通过。
- **四条信任规则**：本次 diff 未发现绕过 Noise 隧道、替换钉住公钥、让主机产物在静态站源内执行或写 `document.cookie` 的新增路径。外壳的 `cache.put` 只来自同源构建清单和哈希核对后的静态响应；没有把下载或业务响应缓存进去。
- 已复跑定向逻辑检查：`mise exec -- pnpm --dir apps/web test:logic test/sw-shell.test.ts test/shell-update.test.ts test/version-reload.test.ts`，**3 文件、85 条通过**，日志为 `targeted-tests.log`。另有发现 2 的独立复现。按 brief 没有重跑全量，也没有重复原有构建/故事套件。
- 未覆盖：iPhone/WebKit 实机、系统真正中止安装、真实通知与产物下载、消息草稿交接、多代发布长期使用。原开发总结的全量与 WebKit 自动检查结果不等同于这些实机分支通过。

## 资源清理

已用同一 state 执行 `stack down`：`cleanup.json` 的 `remaining`、`killed` 均为空，临时根目录和 state 文件已删除。再次 `stack status` 显示没有正在运行的环境；对 stack、Server、Dispatcher、Vite、中转 PID 逐一检查均已退出。未启动 Claude 会话，归档的会话目录为 0。

两个命名浏览器均已关闭，CDP 观察进程已结束；运行了 `mac-dev-cleanup --only browser --min-age 2`，结果为 `nothing to clean`。证据：`stack-down.log`、`status-after-cleanup.txt`、`cleanup-observers.json`、`browser-cleanup.log`，以及 `logs/2026-11-06T00-52-11-442Z/cleanup.json`。没有启动或停止 dev/live，没有推送或发布。

## 相关文档

- [本次审查 brief](../plans/2026-11-06-hosted-offline-shell-review-brief.md)
- [离线外壳 plan](../plans/2026-11-05-hosted-offline-shell.md)
- 开发总结（私有归档 2026-11-05-hosted-offline-shell.md）

## 修复复核

复核提交：`c951df5ee96b6f9e34f593357bf404088193150c`，2026-11-06。已读该提交的实现、测试、文档 diff，以及开发总结末尾「review 后的修复」。本节是对修复后的判断，前面的发现和走查记录保留为历史。

**发布判断：暂不建议发布。** CSS 故障恢复已通过；真实中断产生的半套缓存也不再顶替 A。但新增确认了一个 P2：回滚复用完整缓存后，再升级会删错上一代。完整但未激活的缓存仍有同类归属问题，不能把“装完整”直接等同于“上一代实际在用”。没有发现 P0/P1。

本轮证据归档在 `tmp/2026-11-06-hosted-offline-shell-review/fix-recheck/`，以下文件名相对此目录。只追加本报告；没有改产品代码、依赖、版本号或部署状态。

### 1. CSS 先失败、入口后运行、网络恢复：通过，无需刷新

用 `git archive c951df5e` 在仓库外取 Web 源码，复用现有构建与 API 版本测试钩子生成真实托管产物。浏览器由命名的 `agent-browser` session 启动；本轮使用独立 localhost 静态站，复用 `test/build/static-site.ts` 的 CSP、文件和 404 规则，不需要启动 Server、中转或 Agent，也不使用 dev/live。通过 CDP 观察状态和注入网络/worker 故障，没有修改页面上的产品状态。

在新浏览器中断开 CSS 连接，把入口 JS 的响应延迟 1.5 秒；保持 CSS 故障直到页面 load 后 8.5 秒，期间多次重试也失败。请求日志确认第一次 CSS 失败早于入口 JS 返回，不是只测入口运行后的 error。页面保持「正在加载… / 网络较慢，仍在加载 · 重新加载」，样式规则未就绪。

随后恢复 CSS 请求，不点击刷新、不导航。页面自动请求带 `?retry=` 的 CSS，出现带样式的「连接你的 Mac」。恢复前后 `performance.timeOrigin` 相同，文档计数一直为 **1**；只剩一个 stylesheet，`media="all"`，可读到 **114 条规则**。这关闭了原发现 1 的复现路径。

证据：`recheck.ts`、`events.jsonl`、`css-before.json`、`css-after.json`、`01-css-still-failing.png/.txt`、`02-css-recovered-without-refresh.png/.txt`。截图已实际查看。另定向执行修复者的 Chromium、WebKit 两条真实构建回归测试，**2 条通过、其余 30 条跳过**；`css-build-tests.log`。WebKit 自动检查不等于 iPhone 实机通过。

### 2. A 在用、B 真实安装中断、C 接管：通过，A 仍可离线使用

本轮没有再运行手工向 B 写 `index.html` 的旧脚本。使用同一修复提交生成三套真实构建 A/B/C；为确保旧代码块确实变名，测试钩子分别设置 API 13/14/15，构建号为 `fix-review-A/B/C`。字母是产物标签，不限制下述回滚实验的发布顺序。产品源码未更改。

1. 打开 A，等它安装并控制页面：A 缓存有 **76 个文件，含 index.html**。
2. 静态站换为 B，只悬住 B 的 `hosted-app-*.js` 请求。真实 B worker 进入 installing，其余下载正常进行；观察到 B 缓存有 **74 个文件，没有 index.html**。
3. 对这个 installing worker 调用 CDP `ServiceWorker.stopWorker`，真正终止安装。终止后确认 B 的 74 个文件仍在、没有 index.html，A 仍在用；不是内存替身中的悬空 Promise，也不是手写缓存内容。
4. 静态站换为 C，触发更新并等 C 接管同一个 A 页面。最终只剩 **A、C，各 76 个文件**；B 已清理。A 文档的 `timeOrigin` 不变、文档计数为 1。
5. 选 A 中尚未加载、且 C 静态目录没有的 `assets/HomePage-cE6Ffukw.js`：独立访问静态站确认 **404**；清除浏览器 HTTP 缓存（保留 Cache Storage），再断网。旧页面请求它得到 **200**，SHA-256 与 A 的构建清单一致，真正执行动态 import 也成功，得到 `HomePage` 导出。浏览器响应记录确认由 service worker 回答。

这证明 `index.html` 最后存的完整性判断和半套缓存的清理规则，在原发现 2 的常规中断场景中有效。停止 B 后没有机会运行下载失败的清理分支，仍能保住 A。原发现 2 的这一复现路径可以关闭；“上一代”的其他边界见后两节。

证据：`environment.json`、`B-installing-before-stop.json`、`B-interrupted.json`、`C-takeover.json`、`A-chunk-offline-after-C.json`、`versions-final.json`、`events.jsonl`、`03-A-after-C-offline.png/.txt`、`browser.log`。截图已实际查看。

### 3. 新增 P2：回滚复用缓存后，下一次升级会删掉刚在用的上一代

**位置：`apps/web/sw/shell.ts:68`、`:112`、`:117`。** 完整缓存直接复用是必要的保护，但其创建顺序没有随重新激活更新；`builds()` 仍把创建最晚的完整缓存当成上一代。回滚打破了这个假设。

真实浏览器复现，全部使用正常安装/更新，没有手写 Cache Storage：

1. A 安装并服务页面，然后发布 C，留下缓存 `[A, C]`。
2. 静态站回滚 A，A worker 重新激活。`install()` 发现 A 完整，直接返回，缓存顺序仍为 `[A, C]`。
3. **此时重新打开 A 页面**，确认新文档确实是 A、当前 worker 也是 A。因此它不是经历多代更新的历史旧页面。
4. 仅再发布一次 B。B 激活时把 C 当成上一代，最终缓存为 `[C, B]`，删掉了刚在用的 A。
5. 新打开的 A 文档没有刷新。清除 HTTP 缓存后，它再取自己的 `HomePage-cE6Ffukw.js`，实际得到 **404 / not found**。

这是可稳定复现的回滚后升级问题，不依赖几毫秒的竞态，不属于已接受的“页面隔两代以上才失去旧代码块”。它会让刚回滚恢复使用的页面在下一次更新后切路由失败，仍建议作为发布前 P2 修复。

建议：保留完整缓存复用，同时显式维护激活/使用顺序或上一代身份；选择上一代时不能只看 Cache Storage 创建顺序。补“升级 → 回滚 → 打开新页面 → 再升级一次 → 旧页面加载未访问代码块”的回归测试。

证据：`rollback.ts`、`rollback-result.json`、`rollback-events.jsonl`、`rollback.log`、`04-rollback-A-lost.png/.txt`。结果中 `freshA.timeOrigin` 与最终文档一致，激活记录为 C → A → B，最终请求 404。截图用于记录页面仍为 A 且提示新版本；404 的证据是请求结果和日志，不把截图说成显示了路由错误。

### 4. 两个剩余情况的判断

**静态站真的缺 CSS：可以接受为本轮已知降级行为，不单独阻止发布。** 文件不存在时本来就无法画出正确的应用。新的间隔上限为 4 秒，不会产生紧密循环；保持加载提示比进入无样式应用更可用，文件补齐后还能自己恢复。当前「网络较慢」对 404 的原因表达不够准确，但不必为这次修复扩充错误界面。这个判断针对明确失败（如 404、连接中断）；请求一直悬挂时没有超时重试，并不属于这次已证明恢复的范围。

**存完 index.html、但尚未完成安装/接管就被结束：不建议当作“上一代保证已经修好”而直接接受。** 完整性标记能证明 B 的文件齐全，不能证明 B 曾经激活或服务过页面。若 B 留下完整缓存但从未接管，C 的清理仍会保留 B、删除实际在用的 A，后果与原发现相同。源码可以确定这个状态下的选择结果；“几毫秒”只是正常调度下的估计，本轮没有测量其在 iOS 调度、后台挂起或进程终止下的长度与概率，不能用它代替行为保证。

为定位后一窗口，另尝试在真实 B 的 `skipWaiting()` 调用前用调试断点暂停，再执行 stopWorker；断点处检查通过，B 已包含全部 76 个文件且 A 仍服务页面，但停止操作后调试页面报告 `Target crashed`，未能继续完成 C 接管链。因此**这个附加实验不计作该窄窗口的端到端复现，也不据此报产品崩溃**。脚本与原始结果留在 `completed-interruption.ts`、`complete-stop-events.jsonl`、`complete-stop.log`。上节的回滚实验独立完成，不依赖这个调试实验。

两种缓存归属问题可以沿同一方向修复：把“文件完整”与“何时成为实际在用的一代”分开。当前发布阻挡已有第 3 节的确定性 P2，不需要靠估计窄窗口的概率来决定。

### 5. 验证与清理

- 定向逻辑测试：`mise exec -- pnpm --dir apps/web test:logic test/sw-shell.test.ts test/shell-update.test.ts test/version-reload.test.ts`，**3 文件、91 条通过**；`targeted-tests.log`。
- CSS 构建测试：`mise exec -- pnpm --dir apps/web exec vitest run --project build test/build/hosted-build.test.ts -t '样式表在入口运行前就下载失败了'`，**2 条通过**；未跑其余构建用例、故事或全量，也未重复开发总结里的全量和类型检查。
- 独立浏览器场景使用 Node 24.18.0、真实 Chromium；CSS 和中断安装截图为桌面视口，回滚截图为 390×844。未做 iPhone 实机、业务登录或草稿交接走查；上次验收标准 5 的记录未冒认成本轮重测。
- 所有本轮命名浏览器和临时静态服务器均在 finally 中关闭，构建副本已删除；没有启动 stack 或 Agent，没有碰 dev/live、线上静态站或中转。已执行 `mac-dev-cleanup --only browser --min-age 2`，`agent-browser session list --json` 返回空列表。清理证据见 `cleanup.json`、`rollback-cleanup.json`、`complete-stop-cleanup.json`、`browser-cleanup.log`。

## 第二次修复复核

复核提交：`281b5875db4f87c2625f6e633fc977ee00147f6d`，2026-11-06。已读实现与测试 diff、更新后的 Web AGENTS 和开发总结「review 后的修复」第 3 节。

**发布判断：可以发布。** 上轮确定性 P2 已关闭；完整但未接管的缓存不再冒充上一代。本轮没有发现新的发布阻挡。激活刚开始时被异常终止的剩余窗口，可作为明确保留的异常中断限制接受，理由和验证边界见下文；这不是所有终止时序都已实测通过的保证。此结论替代前两轮的暂缓发布建议，不代表已经执行发布。

证据目录：`tmp/2026-11-06-hosted-offline-shell-review/second-recheck/`。沿用仓库外 `git archive` 构建方法，源码取自本次被审提交；A/B/C 使用原测试构建号和 API 13/14/15。两个独立命名浏览器配合 localhost 静态站，不启动 Server、Agent 或线上连接。只追加本报告，没有改产品代码。

### 1. 原 rollback.ts 的真实浏览器场景：通过

复制上一轮 `rollback.ts` 到新证据目录，保持 **A → C → 回滚 A → 重新打开 A 页面 → 发布 B** 的操作，只将旧的失败断言改成修复后的预期，并加强代码块校验。

- A 首次接管次序为 **1**，C 为 **2**；回滚时 A 缓存的创建位置不变，但次序更新为 **3**。
- 回滚后重新打开 A 页面，再发布 B，B 次序为 **4**。最终缓存为 **A、B**，C 被清理；新 A 文档的 `timeOrigin` 在 B 接管前后不变。
- 选择新 A 页面未请求过、B 静态目录不存在的 `HomePage-cE6Ffukw.js`，独立请求静态站确认 404。清除 HTTP 缓存并断网后，A 页面得到 **200**，SHA-256 与 A 清单一致，动态 import 成功导出 `HomePage`。响应日志显示由 service worker 回答。

证据：`rollback.ts`、`rollback-result.json`、`rollback-events.jsonl`、`rollback.log`、`01-rollback-A-preserved.png/.txt`。390×844 截图已实际查看。此次回归不依赖 HTTP 缓存掩盖丢失的 Cache Storage。

### 2. 完整但未接管的 B：通过

用当前真实 `OfflineShell.install()` 执行 B 的完整下载、哈希检查和最后写入 index.html；存储适配器把操作转到正在运行的浏览器原生 Cache Storage。**没有手写 B 的 index.html 或接管记录，也没有调用 B 的 takeOver()。** A、C 的接管仍由真实构建的 worker 执行。这是安装实现加浏览器存储的集成验证，不冒称本轮再次终止过 B worker。

确认 A 已控制页面且有次序 1；B 完整安装后恰有 **76 个页面文件，含 index.html，没有次序记录**。故意让静态站上 B 专属代码块返回 404，A 请求该块仍得到 404，证明不会从未接管 B 的缓存返回它。随后真实 C 下载并接管同一个 A 文档，B 被清理、A 和 C 留下；清除 HTTP 缓存并断网后，A 的旧代码块仍返回 200。

证据：`unclaimed.ts`、`unclaimed-result.json`、`unclaimed.log`、`02-unclaimed-B-ignored.png`。截图已实际查看。该结果与定向逻辑测试中“装完整但没接管”的清理、读取两类断言一致。

### 3. 激活初期未记下次序就被结束：接受为已知异常中断限制

风险仍存在：浏览器的 worker 激活与 Cache Storage 的次序写入之间没有本实现提供的原子提交。若新 worker 已进入激活、但 `shell.ts:117` 的写入尚未完成就被终止，它的完整缓存可能没有记录；后续发布会把它作为未接管缓存清理。回滚构建则可能仍留着旧次序。不能据此承诺所有已打开页面都永远保住上一实际激活代。

本轮判断**不阻挡发布**，依据不只是窗口长短：修复已把持久记录放在 activate 的第一项工作，在清理旧缓存、显式 `clients.claim()` 和广播 ready 之前；写入前没有网络下载或其他用户操作等待。正常更新及回滚已用真实浏览器确认，安装阶段留下的完整/半套缓存也已和接管代次分开。剩下的是浏览器激活与持久记录交界处发生异常终止的崩溃一致性限制，不再是正常回滚或安装中断就确定选错上一代。

可能的后果是该异常之后的再一次发布让受影响旧页面失去懒加载块，需要刷新进入当前完整构建；它没有引入未经哈希核对的页面文件或主机数据缓存。为消除这一交界处的全部不一致，需要额外的恢复协议，超出这次修复的必要范围。允许带此限制发布，同时保留发布后 iPhone 走查；本轮未强杀这个精确激活窗口，也未测量其概率。

开发总结的“开头两次缓存读取和一次写”应理解为简述，不能当作耗时保证：`turns()` 实际还会枚举缓存并逐个读取记录，之后检查本代 index.html，再写次序。它们都是本地操作，但系统可以在任意 await 处调度或挂起。

### 4. 其他回归核对与验证

- **首次安装、只有一代**：真实浏览器中第一次接管写次序 1，只保留自身；缓存有 76 个清单文件和 1 条接管记录。首次安装/离线首页、探测页、深链接的原构建测试也定向通过。没有空集合导致的错误代次，`NO_SHELL` 的早返回保留。
- **内部记录不是页面文件**：接管记录不在构建清单中，不参与文件下载或哈希清单数量。真实浏览器中普通 fetch 请求 `/__vibench-shell/turn`，断网时失败，联网时走静态站的 HTML fallback，没有返回缓存内的数字。导航路径仍按外壳规则返回 index.html；源码的文件查找入口也不会把这个内部 URL 交给缓存读取。
- **清理与读取**：上一代按记录次序排序，排除自身；本代记录写完再清理。最新的未接管缓存只作可能正在安装的保护，不参与旧文件读取；其他未接管缓存会在随后接管时淘汰。同名完整缓存仍复用，回滚时更新次序，未恢复先删再装的风险。多余缓存/正在安装、无外壳等路径由本轮定向逻辑测试覆盖。
- **定向逻辑测试**：`sw-shell`、`shell-update`、`shell-protocol`、`sw-handlers`、`version-reload`，**5 文件、111 条通过**，`logic-tests.log`。
- **定向真实构建测试**：`-t '发布新构建、回滚|打开过一次就留下'`，**2 条通过、31 条跳过**，`build-tests.log`。没有跑全量、故事或类型检查；没有将修复者的全量结果冒认为本轮重跑。CSS 实现本次未变，未重复上一轮 CSS 走查。
- 浏览器、临时静态服务器均已关闭，仓库外构建副本已删除；`mac-dev-cleanup --only browser --min-age 2` 完成，浏览器 session 列表为空（`browser-cleanup.log`、`browser-sessions-after.json`）。没有碰 dev/live、推送或发布。iPhone 实机、真实通知/产物下载和业务草稿交接仍未在本轮重测。
