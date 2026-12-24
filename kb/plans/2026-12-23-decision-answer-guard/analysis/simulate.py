"""Apply three versions of the record_decision check to what the Router tried to record.

CUR  = the check on live today
R171 = the proposal in Issue #171 (chat passes; a note passes only when the answer entry is linked without Q ids)
NEW  = the user's own words pass (a chat message, or an answer entry that has a note), Q ids allowed beside them

Usage: python3 simulate.py            # counts, before and after the guard went live
       python3 simulate.py --list     # also one line per attempt whose result differs between the rules
Reads the live database read-only.
"""

import json
import sqlite3
import sys
from pathlib import Path

DB = (Path.home() / '.vibench/data/vibench.sqlite').as_uri() + '?mode=ro'
GUARD_LIVE = '2026-12-20T11:31:00Z'
NARROWED = '2026-12-15T00:00:00Z'
show = '--list' in sys.argv

con = sqlite3.connect(DB, uri=True)
con.row_factory = sqlite3.Row


def shape(cid, links):
    """What the links of one attempt point at."""
    out = {'D': 0, 'Q': 0, 'chat': 0, 'note': 0, 'plain_answer': 0, 'typed': 0}
    for link in links:
        if link.startswith('D'):
            out['D'] += 1
        elif link.startswith('Q'):
            out['Q'] += 1
        elif link.startswith('E:') or link.startswith('#'):
            seq = int(link.split(':')[1]) if ':' in link else int(link[1:])
            row = con.execute(
                'select kind, content from crd_entries where coordinator_id=? and seq=?', (cid, seq)
            ).fetchone()
            if row is None:
                continue
            if row['kind'] == 'user.message':
                out['chat'] += 1
            elif row['kind'] == 'user.answer':
                content = json.loads(row['content'])
                if content.get('note'):
                    out['note'] += 1
                else:
                    out['plain_answer'] += 1
                if any(a.get('text') for a in content.get('answers', [])):
                    out['typed'] += 1
    return out


def cur(s):
    return not ((s['Q'] or s['note'] or s['plain_answer']) and not s['D'])


def r171(s):
    if s['D'] or s['chat']:
        return True
    if s['note'] and not s['Q'] and not s['plain_answer']:
        return True
    return not (s['Q'] or s['note'] or s['plain_answer'])


def new(s):
    if s['D'] or s['chat'] or s['note']:
        return True
    return not (s['Q'] or s['plain_answer'])


def report(title, attempts):
    counts = {'CUR': 0, 'R171': 0, 'NEW': 0}
    for cid, where, links, chose in attempts:
        s = shape(cid, links)
        verdict = {'CUR': cur(s), 'R171': r171(s), 'NEW': new(s)}
        for name, passed in verdict.items():
            counts[name] += not passed
        if show and len(set(verdict.values())) > 1:
            marks = ' '.join(f'{name}={"pass" if passed else "REJECT"}' for name, passed in verdict.items())
            print(f'  {cid[-6:]} {where} {marks} {s} | {chose[:70]}')
    print(
        f'{title}: {len(attempts)} attempts, rejected by CUR={counts["CUR"]} R171={counts["R171"]} NEW={counts["NEW"]}'
    )


# After the guard: every attempt, recorded or not.
after = []
for row in con.execute(
    'select coordinator_id, seq, content from crd_entries where kind=\'router.call\' and at>=? and content like \'{"tool":"record_decision"%\' order by at',
    (GUARD_LIVE,),
):
    args = json.loads(row['content']).get('args', {})
    after.append((row['coordinator_id'], f'E:{row["seq"]}', args.get('links') or [], args.get('chose', '')))
report('after the guard', after)

# Before the guard, after the 12-15 narrowing: what was recorded.
before = []
for row in con.execute(
    'select coordinator_id, n, links, chose from crd_decisions where created_at>=? and created_at<? order by created_at',
    (NARROWED, GUARD_LIVE),
):
    before.append((row['coordinator_id'], f'D{row["n"]}', json.loads(row['links']), row['chose']))
report('12-15 to the guard', before)
