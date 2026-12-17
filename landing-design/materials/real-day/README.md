# 真实的一天

Vibench 自己的一个 Coordinator 在 2026-12-17 的真实记录，画成时间线：每个 Worker 什么时候在工作、人说了几次话、仓库里落了哪些提交。给以后做别的东西的人参考，比如 08:41 那一节换成真实的一天、文档里的例子、发布文章的配图。

**草稿，不上页面，不公开。** 用户定的：`site/` 的 08:41 先画故事里的一天，仓库公开以后再考虑加上这一天。

直接用浏览器打开 `index.html` 看。

## 文件

| 文件 | 说明 |
|---|---|
| `data.js` | 数据，`extract.py` 生成，不手改 |
| `labels.json` | 放行清单：哪些 Worker 的名字、哪些提交的标题可以写出来。标题是照原标题改写的，去掉了内部编号 |
| `chart.js` | 画法，一个函数 `drawDay(svg, data, 选项)`，不认是哪一天 |
| `index.html` | 样式，加上数字和点开后的那一行字 |
| `extract.py` | 从数据库和 git 只读取数据，按 `labels.json` 筛 |

换一天：运行 `extract.py`，换掉 `data.js`，画法不用动。换画法：只读 `data.js`。

```
python3 landing-design/materials/real-day/extract.py --db <vibench.sqlite> --coordinator <crd_…> --day 2026-12-17
```

## 数据格式

时刻都是从当天 00:00 起的分钟数（上海时间）。

| 字段 | 内容 |
|---|---|
| `day`、`asOf` | 日期，以及取数据的时刻。没做完的活画到 `asOf` |
| `you` | `{ at, kind }`，`say` 是说话，`answer` 是答题。不含说了什么 |
| `coordinator` | `[[从, 到]]`，从一轮里第一次调用工具到这一轮结束 |
| `workers` | `{ name, task, role, spans }`，一段是从收到活到交回来 |
| `commits` | `{ at, merge, sha, worker, title }`，`worker` 对不上时是 `null` |

`hold: true` 是还没放行的：只有时刻，名字、标题、提交号都是 `null`，图上画成灰的。

## 筛过什么

- **默认不放行。** 没写进 `labels.json` 的一律标 `hold`，`extract.py` 只在终端里打印它们的原文，不写进文件。要补就往 `labels.json` 里加一条再跑一遍。
- 人名、机器名、路径、对话内容、Issue 内容都没有取。提交的作者也没有取。
- 先留空的 Worker：和安全、隐私清理、运维、实机测试、没公开的 Issue 有关的，拿不准。
- 大部分提交留空：没有逐条核对，其中还有别的 Coordinator 和普通会话做的。

## 用之前要知道的

- 这一天还没过完就取了数据，停在 `asOf`。要完整的一天，过了当天再跑一次 `extract.py`。
- 提交是整个仓库的，不只这个 Coordinator。**页面上写「它们交了多少次提交」之前，先分清是谁的。**
- 仓库公开前如果改写过历史，提交号会变，要重取，`labels.json` 里的提交号也要跟着换。
