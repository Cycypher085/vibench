"""Dump every record_decision call since the guard went live, with what each link points at.

Usage: python3 dump.py <since-iso> [--rejected-only] [--full]
Reads the live database read-only.
"""

import json
import sqlite3
import sys
from pathlib import Path

DB = (Path.home() / '.vibench/data/vibench.sqlite').as_uri() + '?mode=ro'
since = sys.argv[1]
rejected_only = '--rejected-only' in sys.argv
full = '--full' in sys.argv

con = sqlite3.connect(DB, uri=True)
con.row_factory = sqlite3.Row


def entry(cid, seq):
    return con.execute(
        'select seq, kind, "from", "to", links, content, at from crd_entries where coordinator_id=? and seq=?',
        (cid, seq),
    ).fetchone()


def question(cid, n):
    return con.execute('select * from crd_questions where coordinator_id=? and n=?', (cid, n)).fetchone()


def describe(cid, link):
    if link.startswith('E:'):
        row = entry(cid, int(link[2:]))
        if row is None:
            return f'{link}=missing'
        if row['kind'] == 'user.answer':
            content = json.loads(row['content'])
            note = content.get('note')
            texts = [a for a in content.get('answers', []) if a.get('text')]
            return f'{link}=user.answer(qs={[a["n"] for a in content.get("answers", [])]}, note={"yes" if note else "no"}, typed={len(texts)})'
        return f'{link}={row["kind"]}'
    if link.startswith('Q'):
        row = question(cid, int(link[1:]))
        return f'{link}=question({row["status"] if row else "missing"})'
    return link


rows = con.execute(
    'select coordinator_id, seq, at, rejected, content from crd_entries where kind=\'router.call\' and at>=? and content like \'{"tool":"record_decision"%\' order by at',
    (since,),
).fetchall()

titles = {r['id']: r['title'] for r in con.execute('select id, title from crd_coordinators')}
total = rejected = guard = 0
for row in rows:
    content = json.loads(row['content'])
    total += 1
    rejection = content.get('rejection')
    if row['rejected']:
        rejected += 1
    is_guard = bool(rejection and 'a Question keeps its answer' in rejection)
    guard += is_guard
    if rejected_only and not is_guard:
        continue
    args = content.get('args', {})
    links = args.get('links') or []
    cid = row['coordinator_id']
    print(f'=== {cid[-6:]} {titles.get(cid)!r} E:{row["seq"]} {row["at"]} {"REJECTED" if row["rejected"] else "ok"}')
    print('  links:', ', '.join(describe(cid, link) for link in links) or '(none)')
    cut = None if full else 260
    print('  chose:', args.get('chose', '')[:cut])
    print('  why:  ', args.get('why', '')[:cut])
    if rejection and not is_guard:
        print('  rejection:', rejection[:200])
    if full:
        for link in links:
            if link.startswith('E:'):
                e = entry(cid, int(link[2:]))
                if e:
                    print(f'  --- {link} {e["kind"]} links={e["links"]}\n      {e["content"][:3000]}')
            elif link.startswith('Q'):
                q = question(cid, int(link[1:]))
                if q:
                    print(f'  --- {link} {q["question"]} | options={q["options"][:600]} | answer={q["answer"]}')
print(f'\ntotal={total} rejected={rejected} guard={guard}')
