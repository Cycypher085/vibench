---
created: 2026-12-20
tags:
  - coordinator
  - mobile
  - web
---

# 在手机工作页收起 Flag 详情

## PRD

T39 的截图里，用户从「下一步」下方点开 F3。操作步骤很长，详情占了输入框上方近半屏。右上角的箭头只能收起进展，用户想继续看对话时，找不到收起详情的地方。

建议在详情右上角放一个始终可点的「收起」。读到长文末尾也能直接收起，输入框里的草稿保留，用户留在当前 Coordinator。用「收起」避免让人以为已经完成了这件事。

1. 从顶部标签、底部「查看」、「其他待办」、首页待办或通知链接进入，同一张详情卡都有这个按钮。没有 Worker 时也能收起。
2. 收起后按现有顺序显示待办。只剩 F3 时，底部恢复带「查看」的摘要，顶部标签仍在，两处都能重新打开。若还有问题要回答，仍优先显示问题。
3. 收起不解除阻塞、不跳到下一件。打开 Worker 再返回，仍先看到原卡。收起后再返回，按原来的路径离开工作页。已失效的链接沿用「回到当前进展」。

## Tech Design

### 方案与边界

沿用地址作为详情是否展开的唯一依据。给 `useMobileWork` 的手机返回值加 `collapseFlag(): void`，仅替换当前历史记录，移除 `flag`。顶部标签仍负责打开，避免只能靠再次点击一个可能已折叠的入口来退出。无需改数据、待办排序、HTTP 或 API 版本。桌面左栏、Thread 编号打开的记录详情和顶部 Worker 标签的排版保持现状。

### 现状

对照截图、发布来源 `270b8d693` 和 `78d0a9a72`，以下三个实现文件在这两版之间没有变化。截图能确认没有收起控件，尚未在 iPhone 上复现。

- `apps/web/src/features/coordinator/MobileWork.tsx` 的 `WorkerStrip` 点标签走 `mobile.target`。同文件的 `MobileActions` 用地址里的编号匹配打开的 Flag，在输入框上方渲染 `.mob-flag`，只有前往 Worker 的操作。进展箭头只改 `Progress` 的折叠状态。
- `use-mobile-work.ts` 的 `replaceTarget` 直接写入 `?flag=N`。Flag 不在 `layers` 中，`mobile.close` 在此无动作，直接后退可能离开工作页。`reset` 还会清除阅读分界和读失败信息，适用于失效目标。
- `mobile.css` 给 `.dock` 限高并允许纵向滚动，输入框贴底。长文使卡尾离开视野，只在末尾加按钮会很难发现。`src/lib/coordinator-mobile.ts` 的 `workActions` 已负责在详情消失后恢复待办摘要。

### 实施与验证

同一项 Web 修复负责以下全部步骤，路径相对 `apps/web/`。

- [ ] 先在 `src/pages/CoordinatorMobile.stories.tsx` 用 `namedWorld()` 派生长标题、多段状态和长路径的样例。从没有查询参数的工作页进入，写草稿，点进展区可见标签，确认出现对应详情和 `?flag=N`。查找「收起 F2 详情」应先因缺按钮失败。用现有 F2 样例覆盖任意编号，避开隐藏的测宽副本。
- [ ] 在 `src/features/coordinator/use-mobile-work.ts` 复制当前查询参数，只删除 `flag`，用 `replace: true`、`preventScrollReset: true` 和原 `location.state` 导航。保留来源、本轮待办与阅读分界。不发 Flag 写请求，不依赖浏览器是否有上一页。
- [ ] 同目录 `MobileWork.tsx` 在卡内放独立的 `type="button"`，可见「收起」，读屏名带实际编号。用 `mobile.css` 把按钮限定在卡片右上角，随外层滚动吸顶，到卡片末尾为止。只固定按钮，长标题和正文可换行、滚动，给按钮留位，避免遮住文字或底部输入框。保留换行、阻塞时长和 Worker 跳转。
- [ ] 断言收起后详情和地址中的编号消失、草稿保留、待办仍在、可以重开。用 `LastFlag` 验证回首页仍有该项、没有「下一件」和额外业务写入。用 `FlagWorker` 验证从 Worker 返回后能收起。调整 `FlagWords` 的名称和末尾断言，将「没有按钮」改为「只有收起按钮且可用」，继续排除所有 Worker 操作。另核对其他待办、失效地址、直接打开链接，以及刷新后不会自行展开。
- [ ] 在包内运行 `STORIES=CoordinatorMobile pnpm test:stories`，覆盖手机导航和处理流程。按[可靠性清单](../docs/reliability-checklist.md) R10，用 390×844 看首屏，向下滚至卡尾，缩小再放大视口，检查按钮中心实际能点到、标题不横溢、输入框可用。检查收起前后阅读位置，区分浏览器测试和 iPhone Safari 实测。收尾按项目规则跑受影响的检查。
- [ ] 更新 `kb/docs/web/data.md` 的「Flag 卡片的按钮」，把无 Worker 时的约束限定于 Worker 入口。验证通过后移除 `kb/known-issues.md` 的 KI-192。

### 并行修改

T39 只交方案和问题登记。后续修复只改上列文件的相关段落。共享的 `mobile.css` 中，T36 负责 `.wk-card`，本修复只动 `.mob-flag` 及其子元素，按区块提交。T37 的 `ThreadColumn.tsx` 和消息逻辑只读。无需改 Worker 归档、发布候选或 live。
