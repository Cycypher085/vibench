"""把 vX/page.html 里的 /*@include 路径*/ 换成文件内容，输出 dist/vX.html（一个自带全部 CSS、JS 的页面）。

用法：python3 build.py v1
include 的路径相对 page.html 所在的目录，可以嵌套。
"""

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PREVIEW = (
    '<!doctype html><html><head><meta charset="utf-8">'
    '<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">'
    '</head><body>{body}</body></html>'
)
INCLUDE = re.compile(r'/\*@include ([^*]+?)\*/|<!--@include ([^>]+?)-->')


def expand(path: Path, depth: int = 0) -> str:
    if depth > 5:
        raise RuntimeError(f'include 嵌套太深：{path}')
    text = path.read_text(encoding='utf-8')

    def sub(m: re.Match) -> str:
        rel = (m.group(1) or m.group(2)).strip()
        return expand((path.parent / rel).resolve(), depth + 1)

    return INCLUDE.sub(sub, text)


def main() -> None:
    names = sys.argv[1:] or ['v1']
    (ROOT / 'dist').mkdir(exist_ok=True)
    for name in names:
        src = ROOT / name / 'page.html'
        out = ROOT / 'dist' / f'{name}.html'
        html = expand(src)
        out.write_text(html, encoding='utf-8')
        print(f'{out}  {out.stat().st_size // 1024} KB')
        # 本地看的：包上发布时 artifact 会加的骨架
        preview = ROOT / 'dist' / f'{name}.preview.html'
        preview.write_text(PREVIEW.format(body=html), encoding='utf-8')
        print(preview)


if __name__ == '__main__':
    main()
