# 回合回报设计稿（定稿：方案 A 第 2 版，2026-11-20）

在线画布：https://claude.ai/artifact/JLLVSFVyAFUnLmTTc3f45h（第 13 版，私有）。这里是画布上各画板的源文件，不能直接用浏览器打开：`.dc.html` 是画布的模板，要在画布里渲染。共用的样式是 `vb.css`，画板里引用的 `/_blob/2d247a07afd361c5048ecf9392a61cdf` 就是它上传后的地址。

| 文件 | 画的是什么 |
|---|---|
| `Main.dc.html` | 桌面会话栏，agent-session-manager#2 的两个回合，可点：回报、生成的消息、步骤、刻度定位、最终回答。步骤是 live 库里的真实数据（113 步、14 步） |
| `TurnPhone.dc.html` | 手机会话页，同样的两个回合，可点 |
| `TurnParts.dc.html` | 折叠时的四个部位（带编号说明）、指着刻度、只展开回报、只展开第一条消息、只展开最终回答、展开步骤并定位 |
| `TurnStates.dc.html` | 回报开头的各种说法、整理中、重新回报中、Reporter 失败、没有回报、进行中和等你回答、步骤的节点、不画成回合卡的块上的回报 |
| `SessionCard.dc.html` | Issue 栏会话卡片的五种情况：已结束、Agent 在工作、等你回答、最后一回合没有回报（另有整理中和失败）、验证会话 |
| `SessionCardPhone.dc.html` | 手机会话卡片 |
| `Header.dc.html` | 会话栏头部改前改后（桌面、手机）和「重新回报」的位置 |

没收进来的：方案 B（回报放在回答之后、标题行挂标签），只有展开键的位置被并入了 A。

设计稿里没画、写在 plan 里的：步骤展开后刻度条标出视野里的步骤（[turn-report-display.md](../turn-report-display.md)「功能与交互」3）。
