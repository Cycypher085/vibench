"""拼出 Deck 画布的画框：src/{A,B,C}.html（展开 <!--@include 路径-->）加上 src/common.js，
写成 project/DeckA.dc.html 等三个能点的画框，再写每一版的几个起始状态（import 它，只换属性）。

用法：
  python3 build.py           # 只写画框
  python3 build.py --index   # 另外重写 project/canvas.json（会盖掉在画布上挪过的位置，只在加减画框时用）

coord.css 是从 ../canvas/project/coord.css 原样复制的，Coordinator 画布改了样式要再复制一次。
"""

import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / 'src'
OUT = ROOT / 'project'
INCLUDE = re.compile(r'<!--@include ([^>]+?)-->')
FONT = "-apple-system, BlinkMacSystemFont, 'PingFang SC', 'Helvetica Neue', sans-serif"
W, H = 1440, 900

VARIANTS = {
    'A': ('DeckA', 'Deck A · 工作页的同胞'),
    'B': ('DeckB', 'Deck B · Project 一条窄条'),
    'C': ('DeckC', 'Deck C · 输入框在中间'),
}
PJ_OPTIONS = ['', 'vibench', 'vibench-site', 'tinyhost', 'dotfiles', 'notes-sync', 'orbit-ops', 'recipe-box']

# 每一版的起始状态：(文件名后缀, 画框标题, 传给 Deck 的属性)
STATES = [
    (
        'Project',
        '选了 vibench，输入框带两个 Issue、「选项」展开',
        {'project': 'vibench', 'tags': '236,241', 'opts': True},
    ),
    ('Issue', '选了 vibench，打开 #236', {'project': 'vibench', 'issue': '236'}),
    ('Empty', '空的 Project（recipe-box）', {'project': 'recipe-box'}),
    ('None', '一个 Project 都没有', {'noProjects': True}),
]
# 2026-12-10 用户挑了 A，B、C 冻结：不再生成，画布上留着它们第一稿的样子（共用的 deck.css 改了它们也跟着变）。
# A 的 Issue 分一行、两行两种画法，各画「全部」和「选了 vibench」
FROZEN = {'B', 'C'}
A_STATES = [
    ('Num', '全部 · 左栏 Issue 带编号（对照）', {'inum': True}),
    (
        'Project',
        '选了 vibench，输入框带两个 Issue、「选项」展开',
        {'project': 'vibench', 'tags': '236,241', 'opts': True},
    ),
    ('Issue', '选了 vibench，打开 #236', {'project': 'vibench', 'issue': '236'}),
    ('Menu', '点开右上角的菜单', {'avaOpen': True}),
    ('Empty', '空的 Project（recipe-box）', {'project': 'recipe-box'}),
    ('None', '一个 Project 都没有', {'noProjects': True}),
]


def states(v: str) -> list:
    return A_STATES if v == 'A' else STATES

NOTES = {
    'A': '用户选了这一版（2026-12-10），保留 Issue 点开后从左栏边上出来、盖在中间栏上的抽屉。'
    '第二轮改了三处：中间栏的输入框和下面的列表同宽，框的边对齐、框里的字和按钮都缩进 12；'
    'Project 的格子第二行只有图标加数字（等你、进行中的 Coordinator、open 的 Issue），悬停看是什么，设置和添加只留图标；'
    'Issue 分「正在进行」「准备做」「其余」三类，不显示编号、Coordinator 和状态；一行（用户定的）：标题在左，右边在「全部」时是 Project，选了 Project 时是时间。'
    '第三、四轮：栏标题大字、浅一点，分组标题墨色加粗，前面一个小箭头、点了折叠；条目深灰，元信息中灰，最浅的也过 4.5:1。'
    '「等你处理」和「进行中的 Coordinator」第二行只写是哪个 Coordinator（Issue 事件写种类），Project 挪到右边时间下面；不写排序说明。'
    '输入框的「选项」展开成下面一块白的托盘，字小一号。'
    '第五轮：中间栏顶部不放额度（额度看设备）；右上角是总菜单（菜单图标加向下的箭头，以后在它左边加快捷入口，当作 menu bar），内容沿用现在的头像菜单，去掉 Deck 取代了的「项目」，加 Workbench，账号在菜单最上面。'
    '分组的箭头在组名右边（和「最近关掉的」一样），组名和栏标题后面都不写数；组名和栏标题、条目的左边缘对齐。另画一框左栏带 Issue 编号作对照。',
    'B': '没选（2026-12-10），留作对照，不再改。'
    'Project 放到最左边一条 76 宽的窄条，左栏整栏都给 Issue；Issue 点开后占掉中间栏；在做的 Issue 只在行尾画几个 state 图标；「等你处理」最新的在上。',
    'C': '没选（2026-12-10），留作对照，不再改。'
    '中间栏像一个启动器，大的输入框在上面；Project 一行一个；Issue 点开后在左栏右边多出一栏，把中间栏推窄；「等你处理」放在一块底色里；额度在输入框下面。',
}


def expand(path: Path, depth: int = 0) -> str:
    if depth > 5:
        raise RuntimeError(f'include 嵌套太深：{path}')
    text = path.read_text(encoding='utf-8')
    return INCLUDE.sub(lambda m: expand((path.parent / m.group(1).strip()).resolve(), depth + 1), text)


def head(title: str) -> str:
    return (
        '<!doctype html>\n<html lang="zh-CN">\n<head>\n<meta charset="utf-8">\n'
        f'<title>{title}</title>\n<script src="./support.js"></script>\n'
        '<link rel="stylesheet" href="coord.css">\n<link rel="stylesheet" href="deck.css">\n'
        '</head>\n<body>\n<x-dc>\n<helmet>\n<style>\nbody{margin:0}\n</style>\n</helmet>\n'
    )


def props_json(props: dict) -> str:
    return json.dumps(props, ensure_ascii=False).replace("'", '&#39;')


def deck_file(v: str) -> str:
    name, title = VARIANTS[v]
    markup = expand(SRC / f'{v}.html')
    script = f"const VARIANT = '{v}';\n" + (SRC / 'common.js').read_text(encoding='utf-8')
    props = {
        'project': {'editor': 'enum', 'options': PJ_OPTIONS, 'default': ''},
        'issue': {'editor': 'text', 'default': ''},
        'tags': {'editor': 'text', 'default': ''},
        'opts': {'editor': 'boolean', 'default': False},
        'rows': {'editor': 'enum', 'options': ['one', 'two'], 'default': 'one'},
        'recentOpen': {'editor': 'boolean', 'default': False},
        'noProjects': {'editor': 'boolean', 'default': False},
        'botSlot': {'editor': 'boolean', 'default': True},
        'dark': {'editor': 'boolean', 'default': False},
        'avaOpen': {'editor': 'boolean', 'default': False},
        'inum': {'editor': 'boolean', 'default': False},
        '$preview': {'width': W, 'height': H},
    }
    return (
        head(title) + markup + '\n</x-dc>\n'
        f'<script type="text/x-dc" data-dc-script data-props=\'{props_json(props)}\'>\n{script}</script>\n</body>\n</html>\n'
    )


def attr(k: str, val) -> str:
    kebab = re.sub(r'([A-Z])', lambda m: '-' + m.group(1).lower(), k)
    if val is True:
        return f'{kebab}="{{{{ true }}}}"'
    return f'{kebab}="{val}"'


def state_file(v: str, title: str, props: dict) -> str:
    name, _ = VARIANTS[v]
    attrs = ' '.join(attr(k, val) for k, val in props.items())
    dp = {'dark': {'editor': 'boolean', 'default': False}, '$preview': {'width': W, 'height': H}}
    return (
        head(title) + f'<div style="height: 100vh; font-family: {FONT}; color: #1d1d1d">\n'
        f'<dc-import name="{name}" {attrs} dark="{{{{dark}}}}" hint-size="100%,100vh"></dc-import>\n</div>\n</x-dc>\n'
        f'<script type="text/x-dc" data-dc-script data-props=\'{props_json(dp)}\'>\n'
        'class Component extends DCLogic {\n  renderVals() {\n    return { dark: this.props.dark ?? false };\n  }\n}\n'
        '</script>\n</body>\n</html>\n'
    )


def index() -> dict:
    boards, order, notes = {}, [], {}
    row_h = H + 120 + 300
    for r, v in enumerate(VARIANTS):
        name, title = VARIANTS[v]
        y = r * row_h
        files = [(f'{name}.dc.html', title + ' · 全部')] + [
            (f'{name}{suf}.dc.html', f'{v} · {t}') for suf, t, _ in states(v)
        ]
        for c, (f, t) in enumerate(files):
            boards[f] = {
                'x': c * (W + 80),
                'y': y,
                'w': W,
                'h': H,
                'title': t,
                'expand': 'fill',
                'is_interactive': True,
            }
            order.append(f)
        notes[f'title{v}'] = {'x': 0, 'y': y - 300, 'text': title, 'kind': 'title1', 'maxW': len(files) * (W + 80) - 80}
        notes[f'why{v}'] = {'x': -560, 'y': y, 'w': 480, 'text': NOTES[v], 'fill': 'gray'}
    return {
        'v': 3,
        'createdOnFiles': {'v': 1, 'at': datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')},
        'title': 'Deck 画布',
        'launch': {'view': 'canvas'},
        'pages': [],
        'boards': boards,
        'order': order,
        'notes': notes,
        'designSystems': [],
    }


def main() -> None:
    for v, (name, _) in VARIANTS.items():
        if v in FROZEN:
            continue
        (OUT / f'{name}.dc.html').write_text(deck_file(v), encoding='utf-8')
        for suf, title, props in states(v):
            (OUT / f'{name}{suf}.dc.html').write_text(
                state_file(v, f'{VARIANTS[v][1]} · {title}', props), encoding='utf-8'
            )
    if '--index' in sys.argv:
        (OUT / 'canvas.json').write_text(json.dumps(index(), ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print('\n'.join(sorted(p.name for p in OUT.glob('*.dc.html'))))


if __name__ == '__main__':
    main()
