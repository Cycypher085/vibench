# /// script
# dependencies = ["playwright"]
# ///
"""生成官网分享图（OpenGraph）的候选版本，存成 out/<版本>.png（1200×630）。

    uv run landing-design/og/render.py [版本 ...]

不写版本就全部重画。用本机的 Chrome（headless），不抢焦点。
- a、b：打开生成好的首页（site/index.html），注入 fleet.css 只留首屏，再经 __hero 换镜头，等船队开到位后截一帧。
  __hero 只在 127.0.0.1 上有，所以这里起一个只监听本机的服务，根目录是仓库。
- c、d：cards.html 里画的卡片。d 用到首页演示的两张截图（cap/），由这里先截。
"""

import functools
import json
import shutil
import sys
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import Page, sync_playwright

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
OUT = HERE / 'out'
CAP = HERE / 'cap'
SIZE = {'width': 1200, 'height': 630}

# 镜头：照 hero.js 的 SHOTS 写法。eye 在哪、看着哪（look 落在 .fleet 的 ax、ay 处）、焦距是 .wrap 宽度的几倍；
# labels 是三家名牌挂在 FLEET 的第几条船上
FLEET = {
    'a': {
        'shot': 'top',
        'spec': {
            'eye': [3, 17, 40],
            'look': [0, 0, -20],
            'ax': 0.58,
            'ay': 0.56,
            'F': 0.82,
            'labels': {'claude': 3, 'codex': 2, 'agy': 4},
        },
    },
    'b': {
        'shot': 'front',
        'spec': {
            'eye': [6, 4.6, 27],
            'look': [-1, 1.5, -16],
            'ax': 0.62,
            'ay': 0.46,
            'F': 0.9,
            'labels': {'claude': 1, 'codex': 2, 'agy': 5},
        },
    },
}
CARDS = ['c', 'd']
# 用户 2026-12-21 选了 B。重画它时同时写到站点里，assemble.py 拼站时放成 https://vibench.dev/og.png
PICKED = 'b'
SITE_IMAGE = REPO / 'landing-design/site/og.png'


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *args) -> None:
        pass


def serve() -> ThreadingHTTPServer:
    srv = ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(REPO)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


def fleet(page: Page, base: str, name: str) -> None:
    cfg = FLEET[name]
    page.goto(f'{base}/landing-design/site/index.html?fleet={cfg["shot"]}')
    page.add_style_tag(path=str(HERE / 'fleet.css'))
    page.evaluate(
        """([name, shot, spec]) => {
          const root = document.documentElement;
          root.classList.add('og');
          root.dataset.og = name;
          const h1 = document.querySelector('.hero .h-hero');
          h1.insertAdjacentHTML('beforebegin', '<div class="og-mark"><span class="wordmark">VIBENCH</span><span class="url">vibench.dev</span></div>');
          Object.assign(__hero.SHOTS[shot].wide, spec);
          __hero.restart();
        }""",
        [name, cfg['shot'], cfg['spec']],
    )
    page.wait_for_timeout(5200)
    page.screenshot(path=str(OUT / f'{name}.png'), clip={'x': 0, 'y': 0, **SIZE})
    # 名牌在 .fleet 里的位置（左、上、右、下），看有没有叠、有没有出边
    print(name, json.dumps(page.evaluate('__hero.tags()'), ensure_ascii=False))


def captures(page: Page, base: str) -> None:
    """d 用的两张：09:13 的工作页和 18:52 的锁屏。去掉「点开看它写的方案」那条说明。"""
    CAP.mkdir(exist_ok=True)
    page.goto(f'{base}/landing-design/site/index.html')
    page.add_style_tag(content='.spot { display: none !important; } .achip.hot { box-shadow: none !important; }')
    for sel, wait in [('#work', 14000), ('#phone', 2500)]:
        page.evaluate(f"document.querySelector('{sel}').scrollIntoView({{block: 'center', behavior: 'instant'}})")
        page.wait_for_timeout(wait)
        page.locator(sel).screenshot(path=str(CAP / f'{sel[1:]}.png'))


def card(page: Page, base: str, name: str) -> None:
    page.goto(f'{base}/landing-design/og/cards.html?v={name}')
    page.evaluate('document.fonts.ready')
    page.wait_for_timeout(300)
    page.screenshot(path=str(OUT / f'{name}.png'), clip={'x': 0, 'y': 0, **SIZE})


def main(names: list[str]) -> None:
    OUT.mkdir(exist_ok=True)
    names = names or [*FLEET, *CARDS]
    srv = serve()
    base = f'http://127.0.0.1:{srv.server_port}'
    with sync_playwright() as p:
        browser = p.chromium.launch(channel='chrome')
        for name in names:
            if name == 'cap' or (name == 'd' and not (CAP / 'work.png').exists()):
                page = browser.new_page(viewport={'width': 1440, 'height': 900}, device_scale_factor=2)
                captures(page, base)
                page.close()
            if name == 'cap':
                continue
            page = browser.new_page(viewport=SIZE, device_scale_factor=1)
            (fleet if name in FLEET else card)(page, base, name)
            page.close()
            print(f'landing-design/og/out/{name}.png')
            if name == PICKED:
                shutil.copyfile(OUT / f'{name}.png', SITE_IMAGE)
                print(SITE_IMAGE.relative_to(REPO))
        browser.close()
    srv.shutdown()


if __name__ == '__main__':
    main(sys.argv[1:])
