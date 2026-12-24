# 发布公开快照

开发留在私有仓库。需要更新公开版本时，在私有仓库根目录用 Node 24、Git 和 gitleaks 8（支持 `dir`）操作。不要添加公开远端，绝不从 master 或任何 worktree 直接推送到公开仓库。

## 准备与复核

运行 `mise exec -- node scripts/public-snapshot/cli.ts prepare`。默认读取本地 master，可用 `--rev <提交>` 指定版本。工作区改动不参加。脚本按网址取公开 master，不改分支和工作区，临时对象由 Git 自然回收。

树相同就结束。否则打开终端列出的 `tmp/<日期>-public-snapshot/<树前12位>/report.md`。该目录只供私下复核，包含私有提交标题、规则、完整差异 `diff.patch` 和供复查用的 `prepared.json`。来源状态依据本地 origin/master，可能滞后。

1. 看排除项、差异和所有告警，逐张打开新增或修改的图片，核对被排除文件的引用在公开版仍读得通。扫描无法判断未登记的名字和间接描述。
2. 私有精确值扫整棵树的路径和文本（含 gzip），跳过二进制正文。清单和白名单在私有工作区的 `kb/confidential/public-snapshot-scan.txt`，重放旧提交也读取当前清单。每行类别、一个 Tab、JavaScript 正则，可加前缀 `(?i)` 忽略大小写。用 `#` 注释，类别不要包含敏感值。gitleaks 扫新增及修改的文件。确认误报后才在根目录 `.gitleaks.toml` 加一条 `[[allowlists]]`，照已有的写法同时限定规则、完整路径和原值，`description` 写原因，单独提交。登记不看行号，文件里加减行不用改，换了值要重新确认。扫描读当前工作区的这份文件，登记后不用改要发布的提交。不用 `.gitleaksignore`，源提交里有也不生效。装了 gitleaks 的机器上，本地验证的测试会逐条核对登记没有多放行。退出 1 表示检查拦截，2 表示用法或环境异常，处理后重新准备。
3. 在同目录 `message.txt` 中把「待写」换成 3–8 行面向公开读者的变化说明，保留标题和 Snapshot-Of 尾注。不照搬私有标题，不写任务号、Issue 号、机器名。

## 确认与推送

Agent 必须在 Question 中给出树哈希、报告位置和完整提交说明，等用户明确同意。内容或来源变化后重新确认。下列命令的参数用报告中的实际值替换。

```sh
mise exec -- node scripts/public-snapshot/cli.ts publish --rev <私有完整提交> --message <报告目录>/message.txt --confirm <树前12位>
```

省略 `--confirm` 只说明操作。确认后重算树、复查来源和公开父提交、重扫，只普通推送新生成的单父快照到公开 master。若公开分支有外部改动，先手工搬回私有仓库并核对来源，禁止强推。推送后匿名回读核对提交与树，结果追加到报告。网络失败时先查公开 master，避免重复操作。

## 推版本标签

发稳定版时，快照推送并核对完再运行 `pnpm release tag <X.Y.Z>`，它把轻量标签 `v<X.Y.Z>` 按网址推到公开 master 最新的快照上，发布 workflow 随即开始。不加公开远端，不推别的标签。没公开过的版本可以加 `--replace` 换到新的快照上，公开之后不能再动。见 `deployment.md`「自动发布」。

## 增加排除项

`kb/confidential/` 整目录禁止公开。源提交含该目录时，必须显式保留这条规则，即使其他规则已覆盖其中的文件。脚本会再检查生成的文件树，有残留就停止。规则先于目录提交时，零匹配也会拦截，等目录提交后再准备。

编辑 `scripts/public-snapshot/exclude.txt`，第一条保留自排除。在要发布的私有提交里一起提交规则和文件。每条规则前紧贴一行或多行以 `#` 开头的原因。例如

```text
# 内部评审附件，未取得公开许可
kb/reviews/internal/
```

发布稳定版时另按 `deploy/release/snapshot.ts` 里批准的名单核对，多排除或漏排除都拒绝。增减规则或 `kb/confidential/` 里的文件，要经维护者同意，并在同一个提交里改名单。`scripts/test/snapshot-approval.test.ts` 核对两边一致。

路径相对仓库根，目录以斜线结尾。星号匹配一层内的字符，独立的双星号匹配任意层，包含隐藏文件。禁止绝对路径、`..` 和 `!` 反选。每条都必须命中文件。只需排除一节时，先拆到同目录独立文件，在新文件开头和原位置说明原因和去向，再按路径排除。其他文件逐字保留。

## 本地验证

运行 `mise exec -- node --test scripts/test/public-snapshot.test.ts`，测试以 `VIBENCH_PUBLIC_REPO_URL` 指向本地裸库绝对路径，`VIBENCH_SNAPSHOT_SCAN_FILE` 指向假清单。正式操作前清除这两个覆盖项。首次快照仍为公开头时，`prepare --rev 5c1d8839` 应得到树 `be19379d86270ad5e635931eaaa7172bc2822ee6` 且没有变化。没有规则的旧版本不能用来追加快照。
