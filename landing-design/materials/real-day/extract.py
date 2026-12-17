"""把一个 Coordinator 真实的一天整理成 data.js，只读数据库和 git。

python3 extract.py --db <vibench.sqlite> --coordinator <crd_…> --day 2026-12-17

只有 labels.json 里逐条放行的 Worker 名字和提交标题会写进 data.js。
没放行的只留时刻，标 hold，名字、标题和提交号都不写；它们的原文只打印在终端里，给筛的人看。
"""

import argparse
import json
import re
import sqlite3
import subprocess
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

HERE = Path(__file__).resolve().parent
TZ = ZoneInfo('Asia/Shanghai')


def minutes(at: str, day: str) -> float:
    """从当天 00:00 起的分钟数。"""
    moment = datetime.fromisoformat(at.replace('Z', '+00:00')).astimezone(TZ)
    return round((moment - datetime.fromisoformat(day).replace(tzinfo=TZ)).total_seconds() / 60, 1)


def read_entries(db: str, coordinator: str, day: str) -> list[tuple[float, str, str, str, dict]]:
    link = sqlite3.connect(f'file:{Path(db).expanduser()}?mode=ro', uri=True)
    rows = link.execute(
        'select at, kind, "from", "to", content from crd_entries where coordinator_id = ? order by seq', (coordinator,)
    )
    entries = [(minutes(at, day), kind, frm, to, json.loads(content)) for at, kind, frm, to, content in rows]
    return [e for e in entries if 0 <= e[0] < 1440]


def work_spans(entries: list[tuple[float, str, str, str, dict]]) -> dict:
    """Worker 从收到活到交回来算一段；Coordinator 从第一次调用工具到这一轮结束算一段。"""
    started: dict[str, float] = {}
    spans: dict[str, list[list[float]]] = {}
    roles: dict[str, str] = {}
    you, coordinator = [], []
    turn = None
    for at, kind, frm, to, content in entries:
        if kind == 'router.call':
            turn = at if turn is None else turn
            args = content.get('args') or {}
            if content.get('tool') in ('open_worker', 'message_worker'):
                name = args['name']
                started.setdefault(name, at)
                spans.setdefault(name, [])
                if args.get('role'):
                    roles.setdefault(name, args['role'])
        elif kind == 'router.turn_end':
            coordinator.append([turn if turn is not None else at, at])
            turn = None
        elif kind == 'worker.turn_end' and frm in started:
            spans[frm].append([started.pop(frm), at])
        elif kind in ('user.message', 'user.answer'):
            you.append({'at': at, 'kind': 'answer' if kind == 'user.answer' else 'say'})
            if to and to != 'router':
                started.setdefault(to, at)
                spans.setdefault(to, [])
    as_of = entries[-1][0]
    for name, at in started.items():
        spans[name].append([at, as_of])
    return {'you': you, 'coordinator': coordinator, 'spans': spans, 'roles': roles, 'as_of': as_of}


def read_commits(repo: str, day: str, as_of: float) -> list[tuple[float, str, bool, str]]:
    out = subprocess.run(
        ['git', '-C', repo, 'log', f'--since={day}T00:00:00+08:00', '--reverse', '--format=%cI%x09%h%x09%p%x09%s'],
        capture_output=True,
        text=True,
        check=True,
    ).stdout
    rows = [line.split('\t', 3) for line in out.splitlines()]
    commits = [(minutes(at, day), sha, ' ' in parents, title) for at, sha, parents, title in rows]
    return sorted(c for c in commits if 0 <= c[0] <= as_of)


def build(args: argparse.Namespace) -> dict:
    labels = json.loads((HERE / 'labels.json').read_text())
    work = work_spans(read_entries(args.db, args.coordinator, args.day))
    workers, held = [], []
    for name, spans in sorted(work['spans'].items(), key=lambda x: x[1][0][0]):
        if name in labels['workers']:
            workers.append(
                {'name': name, 'task': labels['workers'][name], 'role': work['roles'].get(name), 'spans': spans}
            )
        else:
            workers.append({'name': None, 'task': None, 'role': None, 'spans': spans, 'hold': True})
            held.append(f'Worker {name}')
    commits = []
    for at, sha, merge, title in read_commits(args.repo, args.day, work['as_of']):
        label = next((v for k, v in labels['commits'].items() if k.startswith(sha) or sha.startswith(k)), None)
        commits.append(
            {'at': at, 'merge': merge, 'sha': sha, **label}
            if label
            else {'at': at, 'merge': merge, 'sha': None, 'worker': None, 'title': None, 'hold': True}
        )
        if not label:
            held.append(f'提交 {sha} {title}')
    print('\n'.join(held))
    print(
        f'放行 Worker {len(workers) - sum("hold" in w for w in workers)}/{len(workers)}，提交 {sum("hold" not in c for c in commits)}/{len(commits)}'
    )
    return {
        'day': args.day,
        'asOf': work['as_of'],
        'you': work['you'],
        'coordinator': work['coordinator'],
        'workers': workers,
        'commits': commits,
    }


def dump(data: dict) -> str:
    """一条一行，改数据和看 diff 都方便。"""
    line = lambda x: json.dumps(x, ensure_ascii=False)
    body = [f'  "{key}": {line(data[key])}' for key in ('day', 'asOf')]
    for key in ('you', 'coordinator', 'workers', 'commits'):
        body.append(f'  "{key}": [\n' + ',\n'.join(f'    {line(x)}' for x in data[key]) + '\n  ]')
    return (
        '// extract.py 生成。时刻是从当天 00:00 起的分钟数，hold 是还没放行的，格式见 README.md\nwindow.DAY = {\n'
        + ',\n'.join(body)
        + '\n};\n'
    )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--db', required=True)
    parser.add_argument('--coordinator', required=True)
    parser.add_argument('--day', required=True)
    parser.add_argument('--repo', default=str(HERE))
    args = parser.parse_args()
    text = dump(build(args))
    if bad := re.findall(r'/Users/|/home/|~/|crd_|as_0', text):
        raise SystemExit(f'data.js 里有不该出现的内容：{sorted(set(bad))}')
    (HERE / 'data.js').write_text(text)


if __name__ == '__main__':
    main()
