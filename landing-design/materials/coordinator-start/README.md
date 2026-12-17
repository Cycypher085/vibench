# 一句话开一个 Coordinator

来自第三轮 A「一句话开工」的首屏（2026-12-10），整段搬来并重做了动画。

工作页三栏装在产品框里：左栏 Status、Tasks，中间 Thread 和输入框，右边 Workers。框进入视野时，输入框里自己打出「给 Issue 加全文搜索。先出个方案，我看过再动手。」，发送按钮一圈圈地亮，等访客按。之后按 PRD 第 6 节的时刻一、二走：开 search-split（advisor）→ 建 T1 → 开 search-approach 交给它 T1、起 `title`、写 Status → 14 分钟后交了 A1 方案.md → 问 Q1，停在这里等访客。访客在答题面板里选一项 → 记 D1、归档 search-approach → search-split 建 T2–T4 → 开 search-index（codex）和 search-api（worktree）并行。最后发送按钮换成「再看一遍」。

## 和粗稿比改了什么

- 粗稿每来一条就把整个 Thread、Workers、Tasks 重画一遍，每一行都重放淡入，看起来整块在闪。现在 Thread 只往后加，只有新的一行淡入；Workers、Tasks 按名字和编号保留各自的行，变了才原地改字，换组时才挪位置；灯和方块的颜色用过渡。
- Router 在处理时，Thread 末尾一行「Router 在处理···」，头部也写「在处理」，回复出来就收掉。滚动是平滑的。
- Status 改了，那两行淡蓝一下再退掉。
- 句子自己打进输入框，不再一打开就摆在那里。
- 行的写法照 `kb/docs/coordinator/ui/02-work.md`、`03-workers.md`：Task 第二行写交给了谁；Worker 名字后面灰字写 role 和 Agent，第二行写此刻那一步（「Edit src/http/search.ts」），手上的 Task 用 └ 挂在下面。

## 简化

- 输入框是只读的，演示用固定的一句。
- Thread 里的行是这个素材自己的简写，不是工作页的 Thread 画法（没有一块一块的「收到 N 条」，没有时间列、折叠）。
- 没有 Workers 栏点进 session、没有卡片。
- 系统设了减少动态效果时，每一步最多等 0.15 秒，句子直接出现。
