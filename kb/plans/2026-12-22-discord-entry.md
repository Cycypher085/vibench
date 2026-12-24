---
created: 2026-12-22
tags:
  - landing
  - readme
  - onboarding
  - discord
---

# Discord 入口：README、官网、复制提示、onboarding 和菜单

> T174 · 2026-12-21 · 设计稿 A89-1、官网原型 A90-1 已由用户批准（E:3251：Q185、Q186）
> 状态（2026-12-22）：1.2.5 已公开，用户批准开工。Task 1（T178）已完成，官网当天发布，`/discord` 已上线，发布记录见 `landing-design/AGENTS.md`；Task 2（T179）的代码已在 master（`98539dd40`），随下一个产品版本发布；Task 3 的跳转目标已在代码里换成永久邀请 `https://discord.gg/B42hxvnCUb`（T214），等下一版发官网时上线。
> 相关：Issue #153（Discord 社区），T171 的方案 A92-1（频道：#announcements、#general、#bug-reports Forum、#ideas Forum；欢迎与规则频道 #start-here）。

## 已定的

| # | 决定 | 来源 |
|---|---|---|
| 1 | 所有入口写 `https://vibench.dev/discord`，由官网 `_redirects` 302 跳到邀请。以后换邀请只改这一行、重发官网 | Q185 |
| 2 | 官网四处：顶栏、安装段下面那排按钮、页脚，以及点「复制」后命令下面出现的提示 | Q185 |
| 3 | README：顶部链接行加「Discord 社区」，「安装与试用」后加「社区」一节 | Q185 |
| 4 | 产品右上角菜单（新版的总菜单）在「反馈问题」上面加常驻入口「Discord 社区」 | Q185 |
| 5 | onboarding 只在「设置完成」横条加一行，不加步骤、不加别的形式 | Q186 |
| 6 | 跳转目标先用现在的 `https://discord.gg/<旧临时邀请>`（2027-01-20 15:29 UTC 过期）。discord-community-plan 在 #start-here 生成永不过期的邀请后，只换跳转目标 | Router（E:3251） |

不做（A89-1 第 5 节的可选项，用户没选）：安装脚本结束时在终端打印、文档站的顶栏和排障页、「反馈问题」窗口里加 Discord、README 人数徽章。Signal Box（旧版）的菜单不加。

## 文案（用户已在 Q185 批准，照写）

| 用在哪 | 文字 |
|---|---|
| 官网顶栏、页脚 | Discord |
| 官网安装段按钮 | 加入 Discord 社区 |
| 复制后的提示 | 安装遇到问题、想第一时间知道新版本，来 **Discord 社区** 找我们。（加粗部分是链接） |
| README 顶部链接行 | Discord 社区 |
| README「社区」一节 | 见下面 Task 1 |
| 「设置完成」横条 | 新版本的消息和用户之间的交流都在 Discord。**加入 Vibench 社区 ↗** |
| 菜单项 | Discord 社区，右侧小字「更新和交流 ↗」 |

Discord 图形用 simple-icons 的 Discord 路径（CC0，直接写进 SVG，不加依赖），单色、跟文字同色，不用 Discord 的紫色。Discord 品牌规范允许用它指向自己的服务器。

---

## Task 1：官网和 README（1.2.5 公开完成后开）

### 改动文件

| 文件 | 改什么 |
|---|---|
| `landing-design/publish/_redirects` | 加一行 `/discord https://discord.gg/<旧临时邀请> 302`（与 `/install.sh` 同样的写法） |
| `landing-design/site/copy.toml` | `[facts]` 加 `discord = "https://vibench.dev/discord"`。新增 `nav.discord`、`install.community`、`install.copied`（含 `{discord}`）、`install.copied.link`，`intent` 照 A89-1 的表，`keep` 写「用户定的（Q185，2026-12-21）」 |
| `landing-design/site/build.py` | `slots()` 加 `discord`：`<a class="lnk-t" href="{facts["discord"]}" target="_blank" rel="noopener">{install.copied.link}</a>`；`DYNAMIC` 加 `install.copied.link` |
| `landing-design/site/src/index.html` | 顶栏和页脚在 GitHub 后面加 `<a href="[[discord]]" copy="nav.discord"></a>`。`.in-more` 在源码按钮后面加 `<a class="kb" href="[[discord]]"><i data-logo="discord" data-s="17"></i><span copy="install.community"></span></a>`。第 1 步的 `.cmd` 后面加 `<p class="copied" role="status" hidden><i data-logo="discord" data-s="16"></i><span copy="install.copied"></span></p>`。首屏「开始使用」那份由 `page.js` 照原样复制，不用另加 |
| `landing-design/site/src/kit.js` | `MARKS` 加 `discord`。复制按钮的点击处理在成功和失败两种情况下都把同一个 `li` 里的 `.copied` 去掉 `hidden`。提示不自动收起，按钮文字照旧 1.6 秒后复原 |
| `landing-design/site/src/page.css` | `.copied` 的样式照 A90-1：左边 3 px 墨色竖线、纸色底、淡入，减少动态时不做动画。**不放进 `kit.css`**：调查页也用 `kit.css` |
| `landing-design/site/index.html`、`review.html`、`copy.md` | 运行 `python3 landing-design/site/build.py` 重新生成，三个文件一起提交 |
| `landing-design/site/README.md` | 「每一站」表或「改之前要知道的」补一条：复制后的 Discord 提示在哪、两份都有、`{discord}` 由 `slots()` 拼 |
| `README.md` | 顶部链接行在「安装与试用」后插 `<a href="https://vibench.dev/discord">Discord 社区</a> ·`。在「安装与试用」和「贡献」之间加下面这一节 |
| `kb/next-up.md` | 加一条：**2027-01-13 前**确认 `/discord` 已换成永久邀请（现在的邀请 2027-01-20 过期），没换就提醒用户 |

README 新增一节：

```markdown
## 社区

欢迎加入 [Vibench 的 Discord 社区](https://vibench.dev/discord)：新版本发布会第一时间在这里通知，也可以和其他用户交流用法、反馈遇到的问题、提出想要的功能。

可以公开复现的问题也欢迎直接提 [GitHub Issue](https://github.com/reorx/vibench/issues)；安全漏洞请按下面「安全」一节私下发邮件。
```

### 注意

- 按 `landing-design/AGENTS.md`：改了 `copy.toml` 要对照根 README，本 Task 已经一起改。
- 生成时会读工作树里的 `apps/web` 样式。如果 Task 2 同时在改 `apps/web`，先看 `git status apps/web/src/features`，确认 `index.html` 的 diff 里没有混进无关样式。
- `T('编号')` 取不到会抛错，之后的脚本全部停止，`build.py` 不检查这一点。生成后要在浏览器里打开看，确认控制台没有报错。
- 先不发布：发布官网要用户同意。按 `landing-design/publish/README.md`，从要发的那个提交另开 worktree 构建。`_redirects` 已经在拼站的文件里，文件数不变。

### 验收

1. `python3 landing-design/site/build.py` 不报「没有用到」，也不报缺文案。
2. 截两张图：1440 宽的安装段和页脚，390 宽的首屏「开始使用」展开后点「复制」。确认顶栏、按钮、页脚和两份提示都在，控制台没有错误。
3. 运行 `python3 landing-design/site/preview.py start --at '#install .in-more'`，把地址交给用户核对，看完再 `stop`。
4. README 推送前按 `~/.claude/docs/GITHUB_README.md` 的方法预览一遍：链接行和「社区」一节都能点，锚点正常。README 随下一次公开快照才会到 GitHub。
5. **发布后（用户同意才发）**：
   - `curl -sI https://vibench.dev/discord` 返回 302，`location` 是 `https://discord.gg/<旧临时邀请>`。
   - 首页和提交里的 `site/index.html` 逐字节相同。
   - `/install.sh` 的跳转、文档和调查页照常。
   - 在 `landing-design/AGENTS.md`「发布记录」加一行。

---

## Task 2：产品（菜单和设置完成横条，随 1.2.6 发布）

可以和 Task 1 同时开发。**发布 1.2.6 之前，Task 1 的 `/discord` 跳转必须已经上线**，否则产品里的链接打不开。

### 改动文件

| 文件 | 改什么 |
|---|---|
| `apps/web/src/components/community.tsx`（新） | `export const COMMUNITY_URL = 'https://vibench.dev/discord'` 和 `DiscordMark`（单色 SVG，`size` 参数，`aria-hidden`）。只放常量和图形，不放判断 |
| `apps/web/src/features/setup-guide/FirstRunStrip.tsx` | `run.kind === 'done'` 那一支：在 `<p>` 和 `.acts` 之间加 `<p className="sg-comm"><DiscordMark size={14} />新版本的消息和用户之间的交流都在 Discord。<a href={COMMUNITY_URL} target="_blank" rel="noopener noreferrer">加入 Vibench 社区 ↗</a></p>`。在跑和失败两支不加 |
| `apps/web/src/features/setup-guide/setup-guide.css` | `.crd .sg-strip .sg-comm`：放在第 2 列，`display: block`（手机上自然换行），图形 `inline-block` 并下沉 2 px，颜色和上一行一样用 `color-mix(var(--bg) 78%)`，链接用 `var(--bg)`、600 字重、下划线、不拆行。深浅两种主题都用变量，不写死颜色 |
| `apps/web/src/features/deck/DeckHeader.tsx` | `MenuItems` 里「反馈问题」的前面加 `<Drop.Item asChild><a href={COMMUNITY_URL} target="_blank" rel="noopener noreferrer"><DiscordMark size={…与菜单 lucide 图标同尺寸} />Discord 社区<small>更新和交流 ↗</small></a></Drop.Item>`。`MenuItems` 由 `CoordinatorMenu` 共用，Deck、手机 Coordinator 列表（`CoordinatorsPage`）、存储页和 `TopBar`（`components/panel.tsx`）一处改、全部生效 |
| `apps/web/src/features/setup-guide/SetupGuidePage.stories.tsx` | `Done` 的 play 加一条断言：横条里有链接「加入 Vibench 社区 ↗」，`href` 是 `COMMUNITY_URL`，`target="_blank"`。`PhoneDone` 沿用同一个 play |
| `apps/web/src/features/deck/DeckPage.stories.tsx` | `Menu` 的 play 加一条断言：菜单项「Discord 社区」的 `href` 和 `target` 正确，且排在「反馈问题」前面 |
| `kb/docs/web/home-and-projects.md` | 「右栏和总菜单」那段改成：底部是「Discord 社区」「反馈问题」和「退出登录」 |
| `kb/docs/glossary.md` | 加「Discord 社区」：界面上的叫法，指 `vibench.dev/discord` 跳到的 Discord 服务器；出现在总菜单和「设置完成」横条 |

不改：接口、推送、`packages/http`（**不加 `API_VERSION`**），Signal Box 的菜单，托管专属代码（外部链接在托管页面里照常能打开）。用户文档 `landing-design/docs/pages/setup.md` 里写着「设置完成」有两个按钮，这句话加了 Discord 一行之后仍然对，是否补一句交给 1.2.6 的发布 Task 决定。

### 验收

1. 先写断言、看到它失败一次，再实现。开发时用 `STORIES=SetupGuidePage pnpm test:stories` 和 `STORIES=DeckPage pnpm test:stories`。
2. 收尾：
   - `pnpm test:remote stories`（改了核心页面）
   - `pnpm test:remote unit --changed`
   - 在本机根目录跑 `pnpm typecheck`
   - 不跑托管检查（没有改托管专属代码）
   - 提交带 `Verified:` 尾注
3. 截两三张确认能用就交给用户，细节由用户在浏览器里看：
   - 浅色、390 宽的「设置完成」横条（链接在下一行完整显示，不挤成一列）
   - 深色、桌面宽的「设置完成」横条（横条在深色主题里是反色的）
   - 浅色的总菜单
4. 两处链接都在新标签页打开，地址是 `https://vibench.dev/discord`。

---

## Task 3：换成永久邀请（等 discord-community-plan 生成后开，最迟 2027-01-20 前）

| 文件 | 改什么 |
|---|---|
| `landing-design/publish/_redirects` | 把 `/discord` 的目标换成 #start-here 生成的永久邀请 |
| `kb/next-up.md` | 去掉 Task 1 加的那条提醒 |

验收：
- 用户同意后重发官网，`curl -sI https://vibench.dev/discord` 的 `location` 是新邀请。
- 用 `https://discord.com/api/v10/invites/<邀请码>?with_expiration=true` 查，`expires_at` 为 null。
- 在 `landing-design/AGENTS.md` 加一行发布记录。
- 产品、README 和页面都不用改。

---

## 顺序

```
1.2.5 公开完成
  ├─ Task 1 官网 + README ──（用户同意）发布官网，/discord 上线
  ├─ Task 2 产品（可同时开发）──────────────── 随 1.2.6 发布（前提：/discord 已上线）
  └─ Task 3 换永久邀请（T171 生成后，2027-01-20 前）── 只重发官网
```

## 风险

- **邀请过期**：Task 3 没赶在 2027-01-20 前完成，所有入口都会打开「邀请无效」。`kb/next-up.md` 那条提醒用来兜底。
- **官网和 1.2.6 的先后**：1.2.6 先发出去而官网还没发布时，产品里的链接会 404。1.2.6 的发布 Task 要核对 `curl -sI https://vibench.dev/discord`。
- **README 到 GitHub 有延迟**：README 随公开快照出去，之后的快照不会丢这个改动。
