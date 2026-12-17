---
created: 2026-10-11
tags: [ki-61, acceptance, scrolling, codex]
---

# KI-61 独立验收：resize 修复通过，问题仍开放

**结论：部分通过；不能关闭 KI-61。** 当前 Chromium 的视口缩短跟随、主动阅读、问题定位和历史保位通过。此结论只确认新发现的 resize 缺陷修复，未证明原 39px 事故已解决。

验收工具为默认 Codex，当前 master 同 checkout：实现 `6430578`、交接/HEAD `2719846`。产品源码相对此实现无差异；只提交本 review，未改产品或 known-issues，未派生 agent/分支/worktree。实机前 context **19%**。Node 24.18.0、Bun 1.4.2、Codex CLI 0.162.1；独立 Chromium browser `ki61-acceptance`、Storybook 14663、独立 Codex stack。未操作 live 或重启常驻 dev；todo 前后 SHA-256 相同。

证据归档：[tmp/2026-10-11-ki-61-acceptance/](../../tmp/2026-10-11-ki-61-acceptance/)。命令、退出码、脚本取证失败及修正见 [checks.md](../../tmp/2026-10-11-ki-61-acceptance/checks.md)；43 张新截图及 snapshot 已归档，通过 contact sheet 和关键原图实际查看。

| 验收项 | 页面与独立核对 | 结果 / 证据文件（归档目录内） |
|---|---|---|
| 同版本全量测试 | 复用实现者日志：1870 通过、56 跳过；typecheck 全包完成，原轮均退出 0。未重复全量跑 | 通过；`reused/full-test.log`、`reused/typecheck.log` |
| 必要定向检查 | KI61Viewport、LongReply、question、规划展开等 11 通过；另跑 LongHistory 1 通过。两次命令退出 0，筛选跳过分别 347/357 | 通过；`targeted.log`、`history-test.log` |
| 原 resize 红测 | 两次旧实现均结束文字 bottom=755.125 > deskTop=445；阅读回归原本为绿 | 红测成立；`reused/red-test*.log` |
| 无插桩手机/桌面浅深色 | 390×844→564、1280×960→680，DPR1；每组合末尾0、附近100、可信上滑650px，共12个有效新样本。busy=false 后8个跟随 remaining=0，净空7.625–7.875px；4个阅读漂移=0 | 通过；`story-results.json`、`story-*.png/.txt` |
| 问题定位、规划展开、历史分页 | 手机浅/桌面深各3项；缩短后问题顶部误差≤0.5px，规划顶部贴顶栏且scrollY不变，读取历史的正文锚点漂移≤0.5px | 通过；`protected-results.json`、`question-*`、`planning-*`、`history-*` |
| 当前版本真实 Codex 长回复 | 页面发送消息，工具工作时缩短视口；手机/桌面浅色跟随 remaining=0、结束文字净空8px；深色主动上滑650px，新增40段正文和结束后漂移=0，均busy=false。真实四样本与故事12样本分开计数 | 通过；`real-scroll-results.json`、`real-{mobile,desktop}-*.png/.txt` |
| 隔离 stack 页面流程 | 登录、添加临时项目、选择Codex、创建启动、工作/结束/追加（适配步骤1、4–7）；真实提问回答、V1审阅执行及规划展开（15涉及的多会话）；打断工作工具（8）后“未完成/已被你打断”可见、remaining=0 | 通过；`real-question*`、`real-plan*`、`real-execution*`、`real-interrupt*` |
| Codex 原生及产物 | 两会话均实际gpt-6.1-sol/low；初始预览、4条追加、打断输入逐字一致；原生回答HELLO匹配。执行首条严格等于指定V1全文及规划记录路径；previousSessionId、executionSessionId正确、Issue默认不变。5个完成回合正文与页面逐字一致，另有1个原生turn_aborted；hello.txt严格为`HELLO\n` | 通过；`native-audit.json`、`native-output-audit.json`、`real-evidence.json`、`native/`、`hello.txt` |

新浏览器未安装产品调试 hook、网络替换或滚动插桩；`served-register.js` 确认为 resize→keep。Storybook 的 Claude 双会话是静态替身；真实 stack 全部是 Codex，不能用它代替 Claude。旧48组合仅作历史背景，没有重复计入新覆盖。

**缺口与关闭条件：**

- 原事故截图已独立查看并复制为 `reused/original-39px.png`，结束标志未露出；原完整正文、原时序及引擎条件没有重演。resize 红绿测不能证明同因；纯 smooth 中途清 resting 假说仍未确立。
- Safari/iOS **blocked**：复用 `reused/safari-resource.json` 的500“必须启用 Allow remote automation”；本轮未尝试或改系统设置。Chromium手机视口不证明Safari、软键盘/visualViewport/safe-area行为。
- 真实 Claude 相关4–8、11、15流程 **blocked / 未执行**。复用 [KI-52额度证据](2026-10-11-ki-52-acceptance.md)：10-11 **17:10:24.923 +08** 原生429/rate_limit/seven_day，`reused/quota-blocked.json`；本轮强制跳过Claude，没有试额度。11的未认证流程亦未重启/探测Claude，未用Codex冒充。resize未改重启语义，9/10/16–18不在本轮范围。

继续保持开放：需取得原事故条件的有效复现/因果证据，再独立复验，并补Safari及额度恢复后的真实Claude缺口；本轮通过项不构成关闭依据。

清理通过：同state执行stack down，`cleanup.remaining=[]`；status显示无环境，临时根目录/状态文件删除，PID与cwd均无残留，2份Codex记录归档至`logs/2026-10-11T11-02-16-331Z/codex-sessions/`。关闭命名browser、自建Storybook，执行`mac-dev-cleanup --only browser --min-age 2`无待清理项。详见`cleanup-check.json`、`stack-down.log`；既有dev/live进程仍在。

相关：[调查计划](../plans/2026-10-11-ki-61-scroll-follow-investigation.md)、实现交接（私有归档 2026-10-11-ki-61-investigation.md）、[验收范围与方法](../docs/acceptance.md)。
