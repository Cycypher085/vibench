# 官网分享图（OpenGraph）

2026-12-21 为 `vibench.dev` 做的分享图候选（T153）。当时线上首页没有 `og:image`、`twitter:image`、`twitter:card` 和 `og:site_name`，链接贴到 X、Discord 等地方只显示一行字。

**用户选了 B。** `render.py` 重画 B 时同时写出 `../site/og.png`；首页 head 指向 `https://vibench.dev/og.png`（`site/src/index.html`），替代文字在 `copy.toml` 的 `meta.image_alt`，`publish/assemble.py` 拼站时把图放到站点根目录。重画以后要重新拼站、发布才会到线上，X、Discord 等平台还有各自的缓存。

| 版本 | 画法 | 源 |
|---|---|---|
| A 舰队 · 俯瞰 | 首屏的船队代码原样跑，换成 1200×630 的取景，标题在海上方 | `render.py` 的 `FLEET['a']` + `fleet.css` |
| B 舰队 · 迎面 | 首页的迎面镜头再压低、拉近，航母占下半个画面 | `render.py` 的 `FLEET['b']` + `fleet.css` |
| C 标题 + 信号牌 | 纯排版：大标题，右边 Coordinator 牵出三家 Agent 的牌子 | `cards.html?v=c` |
| D 工作页 + 手机 | 首页 09:13 的工作页和 18:52 的锁屏截图叠在一起 | `cards.html?v=d`，截图在 `cap/` |

- 看候选：用浏览器打开 `index.html`，每版下面有在 X 帖子和 Discord 里的模拟。
- 重画：`uv run landing-design/og/render.py [a b c d cap]`，不写版本就全部重画，图存到 `out/`。用本机 Chrome 的 headless，不抢焦点。
- A、B 读的是生成好的 `site/index.html`，首屏的船、海或名牌改了重跑一次就跟上。镜头参数的写法和 `hero.js` 的 `SHOTS` 一样，靠首页只在 127.0.0.1 上露出的 `__hero` 换镜头，所以 `render.py` 自己起一个只监听本机的服务。
- D 的两张截图从首页演示上截，截时藏掉「点开看它写的方案」那条说明。产品界面改了用 `render.py cap d` 重截。
- 图里的标题照 `copy.toml` 的 `hero.title`，事实照 `hero.facts`，是手抄的；那两条改了这里要跟着改，B 重画后再核对 `meta.image_alt` 的描述还对不对。
