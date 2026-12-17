---
created: 2026-12-17
tags:
  - git
  - worktree
  - open-source
---

# 隐私清理之后，worktree 分支怎样合入 master

> 状态：待用户认可（T103）。盘点时间 2026-12-17 中午，master 为 `1bcfe36c`。

## 结论

**git 历史没有改写过，不存在「长在旧图上的分支」。** 发布 Coordinator 问过用户要不要重写历史，用户选了「就这样推，历史照旧公开」（它的 Q28、D10，10:36）。清理是 master 上的普通提交，主要一笔是 `272b64dd`（10:32）：移走 571 份会话记录，把个人路径和机器名换成示例。

依据：

- `origin/master`、清理前后的提交都是当前 master 的祖先，master 只有一个根提交。
- 今天的 master reflog 只有普通提交和合并，没有 rebase、reset。
- GitHub 仓库仍是私有，远端停在 12-16 的 `c9746482`，本地领先的提交都没推。

所以分支照常 rebase、合并，不需要移植。要防的是另外两件事：旧分支新增的会话文件跟着合进来，以及新写的内容又带上真实机器名。

## master 现在的情况

- 移走的 571 个文件没有一个回来，清理之后的合并（含 `f0b1f81c`、`602ebb9a`）没有带回旧内容。
- 清理之后**新写的**提交又带进了真实机器名或个人路径，与旧分支无关：

| 文件 | 命中行 | 来源 |
|---|---|---|
| `kb/plans/2026-12-17-remote-test.md` | 39 | `08fc07a4`，提交说明里也有 1 处 |
| `kb/plans/2026-12-17-usage-pruning.md` | 3 | `7645a9ef`、`d40be6a9`、`8ab10879` |
| `apps/web/test/coordinator-recap.test.ts` | 2 | `4031eee1` |

按发布 Coordinator 的 D11，具体机器信息应写在仓库外的私有目录。这三处在公开前改成角色名即可；提交历史按 D10 保留。

## 合入步骤

每个分支合入前，在它的 worktree 里做：

```bash
git rebase master
git merge-base --is-ancestor 272b64dd HEAD && echo 已含清理
git log --oneline master..HEAD                                  # 只应有本任务的提交
git diff --name-only --diff-filter=A master...HEAD -- kb/sessions   # 应为空
```

然后照常合并。冲突落在清理改过的行时，保留 master 的示例名，只补上本任务的改动。

新写的文档、测试和提交说明用角色名（开发主机、子设备、测试机），不写真实机器名、个人路径和地址。

**不加 hook。** 历史没有改写，没有「旧图」可拦；机器名的规则写进仓库等于又公开一遍。公开前的全量扫描已在 `kb/next-up.md`「公开前再查一次」，由发布 Coordinator 做，上表三处并进去。

## 各 worktree 怎么处理

| worktree / 分支 | 现状 | 处理 |
|---|---|---|
| `vibench-t95` `t95-remote` | 已含清理；1 个提交，4 个文件未提交 | 可以合入。未跟踪的文件里有 1 行真实机器名，提交前改掉 |
| `vibench-t98` `t98-server-pruning` | 已含清理，没有改动 | 照常做 |
| `vibench-t99`（分离 HEAD） | 已含清理，没有改动 | 照常做，合入前先建分支 |
| `vibench-t100` `t100-usage` | 已含清理，14 个文件未提交 | 历史上没问题；仍要等主工作区未提交的 setup-guide 改动（F8） |
| `vibench-t9` `t9-multi-agent-router` | 已含清理；9 个提交（含合并），59 个文件未提交 | 属于发布 Coordinator，由它合入。试合没有冲突 |
| `rewind-design` | 清理前；3 个设计文档提交 | 还要的话 rebase 后合入，试合没有冲突 |
| `vibench/115`、`vibench/47` | 清理前，落后约 1,280 个提交；各有 15、3 个提交 | 试合有冲突，两个 Issue 都在等用户。决定继续时再 rebase，不急 |
| 其余 52 个 worktree | 清理前；提交全在 master 里，没有未提交的改动 | 没有要合的东西，不要再在上面开工 |

没有 worktree 的旧分支：

- `hotfix/queue-pump`：不要合。试合会带回 1 份会话记录。
- `coordinator/bs-3-discarded`：已废弃的草稿，不合。
- `codex-integration`、`codex/agent-model-selection-p1`、`codex/p2`、`plan-as-issue-item`，标签 `live-before-reset-*`，`refs/squash-docs-backup/*`：来自 10 月压缩文档提交之前的旧历史，与 master 的共同祖先很早（前四个和标签是根提交）。**不要合**，`codex/p2` 试合会带回 33 份会话记录。

没有 stash。

## 旧引用什么时候清理

- 只要推送时只推 master（`git push origin master`，不用 `--all`、`--tags`、`--mirror`），本地旧引用不会公开，不清理也安全。
- 52 个已合入的 worktree 和对应分支可以删，顺带腾磁盘。有些属于别的 Coordinator，先列清单给用户同意，再用 `git worktree remove` 和 `git branch -d`（不加 `-D`）。删之前把 worktree 里 `tmp/` 的证据移到主仓库。
- 10 月的旧引用等仓库公开、稳定后再由用户决定。

## 如果以后真要改写历史

目前已决定不做。改主意时先停掉所有 worktree 的提交，并给改写前的 master 留一个引用 `<旧 master>`。改写后：

1. 分支用 `git rebase --onto master $(git merge-base <旧 master> <分支>) <分支>` 移植，只搬自己的提交，不用 merge。
2. 合入前看 `git log master..<分支>`，只应有本任务的提交；出现别人的旧提交就说明没移植干净，不要合。
3. 到那时再加拦截旧提交的 hook。
