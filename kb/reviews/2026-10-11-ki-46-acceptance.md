---
created: 2026-10-11
tags: [ki-46, acceptance, latency, audit]
---

# KI-46 有限调查独立验收（6117727）

默认 Codex 在当前 master 独立审计：先读采集/校准脚本，再从原始 trace 离线重算，不执行调查者的分析脚本。采样基线 `f9bb533` 至 `6117727` 只有调查 session 文档变动；样本条件为Chromium155、390×844/DPR2、前台online、本机Vite。**结论仅为本轮导航/预览未复现，KI-46保持开放，根因未知；没有产品修复或关闭依据。** 未机械重跑两轮、全量测试或调用真实 Agent。

## 独立核对

两轮原始 trace 与各自 samples 文件一致，均为10导航+5预览；检查动作、DOM目标、rAF的顺序及10次预览输入/cache/DOM全文一致。按 nearest-rank 重算（ms）：

| DOM目标 | 样本 | P50 | P95 | 最大 | 分布 |
|---|---:|---:|---:|---:|---|
| 导航 | 20 | 23.5 | 338.1 | 351.8 | 16次<100；4次100–500 |
| 预览 | 10 | 317.1 | 322.5 | 322.5 | 10次100–500 |

两轮导航最大351.8/338.1、预览最大322.5/317.3；预览下一rAF最大331.6。10次预览分段均齐：输入→timer 304.1–312.5、timer→QueryFn 0.3–1.9、QueryFn→fetch 0–0.1、fetch→headers 2.3–8.1、headers→JSON 0.1–0.6、JSON→cache 0–0.2、cache→DOM 0.3–1.3。分段事件日志与字段取时存在最高约0.1ms差异，未把它们强行视为同一次读时。

四项校准审计成立，但覆盖有限：

- 人工1200ms HTTP：服务自身收发1202.8ms，浏览器fetch→headers1208.7ms、输入→DOM1516.8ms；延迟落在人工网络等待段，不是原事故复现。
- 旧GET晚于新push：脚本以Promise阻塞读取，trace证实push/sync在release之前，返回值与缓存标题保护断言为true；不是实际晚HTTP响应重演，原始标题副本未单独归档。
- 旧source晚回调：假source重连后关闭断言为true，晚回调后没有新增receive/sync；没有假source创建/关闭的精确时标，也没有真实SSE断线重演。
- 离开/返回：trace、UI等待和空表单截图相符；只证明返回后表单出现，不证明请求取消、草稿保留或真实订阅恢复。

六张原截图及snapshot已复制并实际查看：人工HTTP正文、返回空表单、两轮看板、两轮最新预览均相符。第二轮预览已更新，但模型目录仍“正在读取设备的 Agent 和模型…”，effort不可用、启动禁用；不能用预览成功代表整张表单就绪。

## 发现与缺口

- **统计口径需修正**：`tmp/2026-10-11-ki-46-investigation/analyze.mjs:18` 用 `url.includes('/api/')`，误计每轮一个Vite `/src/lib/api/client.ts` 资源。实际记录是38个API（2 SSE、36普通HTTP、35普通HTTP完成），不是40/38/37。此前登录、建项目/草稿未在两轮CDP中完整采集，“含初始化”仅涵盖两轮整页加载。该误计不改变导航/预览结论。
- **目录尾段被截断**：第二轮请求 `98897.848` 只有request/fetch.start，无headers、finish、failed及Resource Timing完成项；同一浏览器时钟到最后记录已等待2283.1ms，最终耗时及协议未知。完整请求最大headers2085.6ms来自第一轮目录；第二轮已完成请求最大19.3ms不是全部请求上界。不能据此排除目录迟到25秒。
- **DOM与像素**：`instrument.js:59` 的目标是文本/路径/视图条件，MutationObserver加下一rAF不保证布局、可见区域、合成或实际显示；截图是稍后滚动取得的静态补证。导航未等模型目录，缺真实像素时间及无插桩对照。
- **HTTP与时钟**：有响应的浏览器→Vite连接均记录HTTP/1.1；未测代理后的链路或HTTP2。浏览器performance、CDP、服务时钟分别计算，未跨时钟相减。35个完整普通HTTP的finish timestamp均早于response event timestamp，不能相减解释下载；fetch→headers含浏览器调度，headers→JSON含读取/解析，不是纯网络TTFB/download。请求前queue、Server收发及复用连接的缺失connect字段仍unknown。
- **SSE覆盖**：每轮原始浏览器记录窗口约4秒，空订阅各1连接，仅ready（3.1/9.7ms）；15秒ping、45秒静默恢复、真实session/timeline、推送→cache→等待指示DOM均未覆盖。窗口内close=0不能证明泄漏。真实等待指示未测；Claude weekly limit仅沿用协调者/调查说明，本目录无17:10原生额度日志可独立复核，未重试。Safari、后台/真实网络、生产构建仍未测。
- **证据完整性**：失败校准轮/桌面原截图被覆盖、原始stack清理日志被移除，沿用归档说明，无法还原全部执行历史；`check-cleanup.mjs` 本身只写检查摘要，不能充当独立进程检查。

本轮另用ps/lsof核对7个原PID、5个环境端口、最终校准HTTP端口62956及交接CDP端口61478，无进程/监听；命名browser进程无命中、原临时根与state均不存在。本次纯离线审计未启动资源，无需实机context检查或资源清理；未操作dev/live/.live。todo SHA256维持 `263525b0735c95fcdee8bac3da62935325ebfe73d0ee844266c8f1a4e90d3d36`。

证据：`tmp/2026-10-11-ki-46-acceptance/`，含独立脚本、`independent-audit.json`、`boundary-audit.json`、`current-cleanup.json`、原trace/校准及六张已查看截图；`manifest.json`记录复制件SHA256。只提交本review，不改产品、known-issues或todo。

## 相关文档

- [调查计划](../plans/2026-10-11-ki-46-latency-investigation.md)
- 调查记录（私有归档 2026-10-11-ki-46-investigation.md）
