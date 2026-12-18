# vibench.dev 整站

用仓库已有的依赖和 Node 24，在本目录执行。调查页文案、题目、选项和意图都在 `../survey/form.json`。改题或改邮箱旁的同意说明要递增 version，保留旧选项编号的含义。旧版答卷按原始编号显示，按 Git 历史查当时的文字。

## 只在本地预览

整站包含文档。拼站前先按[文档说明](../docs/README.md)生成正式版。草稿或过期时拼站会退出，原有 dist 不会更新。只看文档草稿用 `uv run ../docs/build.py --draft --serve`。

```sh
uv run --no-project python -B assemble.py
node --test test/*.test.ts
pnpm dlx wrangler@4 d1 migrations apply DB --local
pnpm dlx wrangler@4 dev --local --port 8787
```

打开 [首页](http://127.0.0.1:8787/) 或 [调查页](http://127.0.0.1:8787/survey)。只看样式可直接打开 dist/survey.html。改了源文件要重新拼站。构建只读已生成的首页、共享样式和字体，不带校对页与文案清单。dist 会清空重建。

新启动预览、还没交卷时，在另一个终端运行 `node test/local.ts`。它会写入三份本地测试答卷并触发每分钟五次的限制。等下一个窗口再用浏览器提交。用下面的 list 查看 normal 排在 fast、bot 前面，后两份有可疑标记。再用 normal@example.org 提交，确认只显示最后一份。标记该编号后旧答卷也不出现。

## 人工发码

```sh
node answers.ts list
node answers.ts done 12
```

默认只看本地。正式使用时分别执行 `node answers.ts list --remote` 和 `node answers.ts done 12 --remote`，把 12 换成实际答卷编号。答卷只在终端查看，不转存。作者看过再按中转管理说明使用 `invite create --note '调查 #12'`，备注不放邮箱。发邮件时才生成，一码一台 Mac，七天有效，发完再标记。暂不接 listmonk。以后要同步前先征得用户同意，更新隐私说明，再确定如何用 invited_at 筛选和同步邮箱。

## 发布任务使用

正式站 `vibench.dev` 已绑定 Worker `vibench-site`，D1 为 `vibench-survey`。远端答卷命令使用 `cf` 的登录身份，先用 `cf auth whoami` 核对账号。本地仍用 Wrangler。更换配置里的数据库 ID 后，本地库也会换，重新执行上面的本地迁移即可。线上每分钟五次是每个 Cloudflare 节点的近似限额，计数传递期间可能多放行请求。

发布前先取得用户同意。有新迁移时先运行 `cf d1 migrations apply "$(jq -r '.d1_databases[0].database_id' wrangler.jsonc)" --dir worker/migrations`。不要重复建库或绑定域名。

运行 `uv run --no-project python -B assemble.py`。首发用 cf 1.1.0，在独立临时目录按原结构复制 publish 下的 dist、worker、wrangler.jsonc 和相邻 survey 下的 form.json。在副本的 publish 目录安装 cf 和 wrangler 4，执行 `cf migrate`，在生成的 cloudflare.config.ts 中设置 worker.domains 为 `["vibench.dev"]`。迁移目录通过上述命令的 --dir 指定。核对转换提示、绑定和依赖后移除生成的迁移阻断语句。执行 `cf deploy --dry-run`，确认只有原有七个文件和 dist/docs/ 下每页一份 HTML、docs.css、docs.js（首批共 19 个文件，不含 .source-hash），再执行 `cf deploy`。

保持请求日志、预览地址和 workers.dev 关闭。上线后验证首页演示、提交、远端 list 和 done，按测试编号和邮箱清理测试答卷。安装脚本跳转留到稳定版可下载后再加到 _redirects。
