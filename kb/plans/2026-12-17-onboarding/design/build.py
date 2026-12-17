"""把 src/ 和产品现在的样式拼成一个能单独打开的 setup-guide.html。

在仓库根目录运行：python3 kb/plans/2026-12-17-onboarding/design/build.py
产品的 CSS 从 apps/web 现读，所以产品改了样子，重新拼一次就跟上。
"""

import json
import re
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
FEATURES = ROOT / 'apps/web/src/features'
PRODUCT_CSS = [
    'coordinator/coordinator.css',
    'coordinator/answer-panel.css',
    'coordinator/mobile.css',
    'deck/deck.css',
    'deck/lists.css',
    'deck/start-composer.css',
]
QR_SCRIPT = (
    "import { renderSVG } from 'uqr';"
    "process.stdout.write(renderSVG('https://app.vibench.dev/', { border: 0, blackColor: 'currentColor', whiteColor: 'none' }))"
)


def marks() -> dict[str, list[str]]:
    """三家的标志，从 ProviderLogo.tsx 里取。"""
    source = (FEATURES / 'agents/ProviderLogo.tsx').read_text()
    found = re.findall(r"^  (\w+): \{\s+viewBox: '([^']+)'.*?\n    d: '([^']+)'", source, re.M | re.S)
    return {name: [box, path] for name, box, path in found}


def qr() -> str:
    """示意的二维码，内容只是托管网址，不是配对链接。"""
    return subprocess.run(
        ['node', '--input-type=module', '-e', QR_SCRIPT],
        cwd=ROOT / 'apps/web',
        check=True,
        capture_output=True,
        text=True,
    ).stdout


def main() -> None:
    page = (HERE / 'src/page.html').read_text()
    parts = {
        '/*__PRODUCT_CSS__*/': '\n'.join((FEATURES / name).read_text() for name in PRODUCT_CSS),
        '/*__GUIDE_CSS__*/': (HERE / 'src/guide.css').read_text(),
        '/*__MARKS__*/': json.dumps(marks()),
        '/*__QR__*/': qr(),
        '/*__FRAMES__*/': (HERE / 'src/frames.js').read_text(),
    }
    for slot, text in parts.items():
        page = page.replace(slot, text)
    out = HERE / 'setup-guide.html'
    out.write_text(page)
    print(f'{out.relative_to(ROOT)} {len(page) // 1024} KB')


if __name__ == '__main__':
    main()
