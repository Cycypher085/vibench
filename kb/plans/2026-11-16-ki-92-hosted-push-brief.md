# KI-92 · hosted-push 偶发等不到通知：找到卡住的一步，确定性复现后修掉

- 执行：claude（fable / high），herdr 派发。工作目录是主 checkout `/Users/alice/Code/vibench`，就在 master 上，不开 worktree。
- 说明由协调的 agent 写，「已定的事」里标了哪些是用户定的、哪些是协调者定的；后者你有更好的理由可以不照做，在总结里写明。
- 开工前读：根 `AGENTS.md`（尤其「测试」）、`apps/e2e/AGENTS.md`、`apps/web/AGENTS.md`、`kb/docs/web/notifications.md`、`kb/known-issues.md` 的 KI-92。
- 临时文件、脚本、证据、总结都放 `/Users/alice/Code/vibench/tmp/2026-11-16-ki-92/`，不另开文件夹。

## 背景

`apps/e2e/test/hosted-push.test.ts` 在 CDP 投递推送之后，偶尔 10 秒等不到通知（`timed out after 10000 ms waiting for 1 notifications`），从 10-25 起断断续续出现，只在完整的 `pnpm test:hosted` 里出现，重跑就过。`deploy_all.sh` 发布前跑完整托管检查，所以它会挡住发布：2026-11-16 就因为它失败了一次发布。

当天第一次拿到 11-11 加的诊断（日志 `tmp/test-runs/hosted-20261116-195406.log`，搜 `last seen`）：

- content 用例（`push spec 3, 4 · what the service worker shows`）的第 6 条推送：`pushOtherVersions[1]` 配本主机的 hostId，应显示一条**没有 tag** 的通用通知。
- `delivered: 6`、`shown: []`，唯一的 worker `activated` / `running`，`errors: []`；前 5 条都显示了。

同一天重跑发布又失败一次（`tmp/test-runs/hosted-20261116-200637.log`），还是 content 用例，这次在第 16 条推送（畸形内容的循环里），诊断相同：`delivered: 16`、`shown: []`、worker `activated` / `running`、`errors: []`。连着两次，发布被它挡住，**这个任务是在给发布解围**，修好之后由协调者重新发布。

也就是说，worker 没停、没报错，同 tag 替换的竞态也不适用（这条没 tag）。推送处理是 `apps/web/sw/sw.ts` 的 `push` 监听 → `apps/web/sw/handlers.ts` 的 `onPush`：先 `await owner()`（托管构建里是 `PairingStore.noticeOwner()`，读页面和 worker 共用的 IndexedDB），再 `registration.showNotification`。协调者的推测（未证实）：其中一步一直不 resolve，`event.waitUntil` 挂着，所以没有错误也没有通知。也可能是 CDP 的 `ServiceWorker.deliverPushMessage` 根本没把 push 事件派到 worker，这要靠打点区分。可以从这里看起：worker 里的 `PairingStore`（`apps/web/src/lib/tunnel/store.ts`）缓存一个 IndexedDB 连接（`database()`），`run()` 要等事务 `complete`；页面也开着同一个库，readonly 事务会排在与之重叠的 readwrite 事务后面（推测，未证实）。

## 目标

查清这条推送停在哪一步、为什么，给出确定性复现，按根因修掉。如果根因在产品代码里（例如 worker 读归属卡住，真实用户就会收不到通知；Safari 连续几次推送不显示通知会取消订阅），修产品，不只修测试。

## 完成的标准

1. 有证据说明卡在哪一步：worker 里的打点（收到 push、读完归属、`showNotification` 返回，或你认为更合适的点）在超时时随诊断一起打印。打点留在代码里，下次失败时直接可读。
2. 确定性复现：用注入的延迟、挂起或放慢那一步，让原来的用例（或一个照它写的新用例）**每次**都失败；修完后它通过。复现脚本或测试钩子的说明写进总结。
3. 修复之后：`pnpm --dir apps/e2e test:hosted test/hosted-push.test.ts` 通过；改了 `apps/web/sw/` 就跑 `pnpm --dir apps/web test:build`；收尾在根目录跑一次 `pnpm test --changed` 和 `pnpm typecheck`，以及 `pnpm test:hosted --changed`（`sw/` 和托管检查属于托管专属代码）。
4. `kb/known-issues.md` 的 KI-92：修掉就删除这一条（根因写进提交说明）；没修掉就按新的发现改写「现象」「诊断」「处理方向」。

## 已定的事

| 问题 | 决定 | 谁定的 |
|---|---|---|
| 交给谁 | fable / high：根因未知、涉及时序，之前的处理没奏效 | 协调者（按用户的长期偏好） |
| 怎么证明修好 | 确定性复现在修前稳定失败、修后通过。按机制修了却复现不出来，才允许连跑，不超过 5 次 | 用户（根 `AGENTS.md`「测试」） |
| 能不能只把 10 秒改长 | 不能单靠加长时限。查出确实只是慢（例如负载下 IndexedDB 首次打开要十几秒）才可以，并在总结里给出数据 | 协调者 |
| 测试里的诊断 | 保留并补充，不要删 | 协调者 |

## 范围

- `apps/web/sw/`（`sw.ts`、`handlers.ts`）和它读归属用到的 `PairingStore`（`apps/web/src/lib/pairing/`）。
- `apps/e2e/src/hosted/push-browser.ts`、`apps/e2e/test/hosted-push.test.ts`，以及需要的测试钩子（`apps/e2e/src/hosted/*-hook.ts` 的做法见 `apps/e2e/AGENTS.md`）。
- 只在测试里用的打点或注入点：生产构建里不能有可被外部触发的延迟开关。

## 不做

- 不改推送信封、`API_VERSION`、Server 的推送发送逻辑；真需要改，先停下来在总结里说明理由，不要动手。
- 不处理 KI-92 以外的偶发失败。看到别的问题，写进总结的「发现的其他问题」，不去修。
- 不改 `kb/next-up.md`、根 `AGENTS.md`：由协调者在你完成后更新。

## 怎么做

- 先测试后修复（TDD）：先让复现稳定失败，再改。
- **不要连跑、不要并行开几组测试**：一次只跑一组，用户会注意到满载的 CPU。根目录的测试命令全机排队；`pnpm --dir apps/e2e ...` 单个文件不排队，跑之前用 `ps` 看一眼有没有别的 `test:hosted` 在跑，有就等它结束。
- 不要运行 `./deploy_all.sh`，重新发布由协调者做。派给你时上一次发布可能还在跑最后两步检查（`apps/web` 的 `test:build`、中转的慢测试，日志 `tmp/deploy-all-20261116-rerun.log`，结果已定是失败），一两分钟后结束；在它结束前不要跑浏览器测试。
- 不碰 live（`~/.vibench`、`vibench upgrade|service ...`），不碰 dev 组的进程。

## 约束

- **格式化钩子**：用 Edit/Write 改 `apps/web`、`apps/e2e` 下的 `.ts`/`.tsx`，编辑后的格式化钩子会把整个文件重排。这些文件用脚本做精确替换（写在 tmp 文件夹里），diff 只留有意的改动。`.md` 用 Edit 没问题。
- 只改上面「范围」里的目录和 `kb/known-issues.md` 的 KI-92 一条。
- 直接在 master 上提交，用 `git commit -- <路径>`，只提交自己改的文件：别的 agent 和协调者共用这个工作区和 index。不 push，不合并别的分支。

## 完成时

- 总结写在 `/Users/alice/Code/vibench/tmp/2026-11-16-ki-92/summary.md`：根因（或排除了什么）、复现方法和修前修后的日志路径、改了什么、跑过的测试命令和结果日志、自己做的决定、发现的其他问题。
- 用 `/kb ss` 写 session 总结并一起提交。
- 最后回复一句话：总结文件的路径。
