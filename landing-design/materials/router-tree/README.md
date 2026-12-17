# Router 分给 Worker

来自第三轮 C 的第 2 段（2026-12-10），原样搬来。

左边是用户的一句话和 Router，右边四个 Worker（search-split advisor、search-index、search-api、search-review），每个写着 Agent（claude 或 codex）、role 和此刻的情况，用曲线连到 Router。点一个 Worker，那条线变深，Router 下面显示它交回来的话。

## 简化

- 线是按格子的位置算出来的（`ResizeObserver` 跟着重画），760px 以下改成上下堆叠、不画线。
- 这张图是落地页的示意，产品里没有这样的图。
