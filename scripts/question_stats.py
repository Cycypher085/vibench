"""Read-only statistics over Coordinator Questions in a Vibench database.

Usage: python3 -I scripts/question_stats.py <path to vibench.sqlite> [--since 2026-12-22T00:00:00Z] [--cap 6]

Opens the database with mode=ro and prints counts only, no question text. First used for the 2026-12-21
measurement in kb/notes/2026-12-21-product-research/; the follow-up a week after Worker questions shipped
(kb/plans/2026-12-21-worker-questions-and-artifact-loop/worker-questions.md step 10) adds `--since` for the window
and the lines on proposed Questions and proposal reminders.
"""

import argparse
import json
import re
import sqlite3
import statistics
from collections import Counter
from datetime import datetime

ARTIFACT_ID = re.compile(r'\bA\d+(?:-\d+)?\b')
APPROVE_WORDS = ('批准', 'Approve', 'approve')
REVISE_WORDS = ('要改', 'Request changes', 'request changes')


def parse_time(value):
    return datetime.fromisoformat(value.replace('Z', '+00:00'))


def load(path, since):
    conn = sqlite3.connect(f'file:{path}?mode=ro', uri=True)
    conn.row_factory = sqlite3.Row
    rows = conn.execute('select * from crd_questions where created_at >= ?', (since,)).fetchall()
    artifacts = conn.execute('select count(*) from crd_artifacts').fetchone()[0]
    columns = {r['name'] for r in conn.execute('pragma table_info(crd_questions)')}
    # When each group was put to the user: the entry of its ask_user call (a release, for proposed ones).
    asked_at = {
        (r['coordinator_id'], r['seq']): r['at']
        for r in conn.execute(
            'select e.coordinator_id, e.seq, e.at from crd_entries e join crd_questions q'
            ' on q.coordinator_id = e.coordinator_id and q.asked_entry = e.seq where q.created_at >= ?',
            (since,),
        )
    }
    reminders = conn.execute(
        "select count(*) from crd_entries where kind = 'system.event'"
        " and json_extract(content, '$.event') = 'proposal_reminder' and at >= ?",
        (since,),
    ).fetchone()[0]
    conn.close()
    return rows, artifacts, 'proposed_entry' in columns, asked_at, reminders


def is_approval(options):
    names = ' '.join(o.get('name', '') for o in options)
    return any(w in names for w in APPROVE_WORDS) and any(w in names for w in REVISE_WORDS)


def pct(part, whole):
    return f'{part}/{whole} ({part * 100 / whole:.0f}%)' if whole else f'{part}/0'


def was_proposed(row, has_column):
    return has_column and row['proposed_entry'] is not None


def sent(row, has_column):
    """Put to the user: asked by the Router itself, or proposed by a Worker and released."""
    return not was_proposed(row, has_column) or row['asked_entry'] != row['proposed_entry']


def report_proposals(rows, has_column, reminders):
    if not has_column:
        print('proposed Questions: the database has no proposed_entry column (before Worker questions)')
        return
    for_worker = [r for r in rows if r['for_worker']]
    proposed = [r for r in rows if was_proposed(r, has_column)]
    released = [r for r in proposed if sent(r, has_column)]
    print('Worker-proposed among Questions for a Worker:', pct(len(proposed), len(for_worker)))
    print('  released:', pct(len(released), len(proposed)))
    print(
        '  cancelled before release:',
        pct(sum(1 for r in proposed if not sent(r, has_column) and r['status'] == 'cancelled'), len(proposed)),
    )
    print('  still proposed:', pct(sum(1 for r in proposed if r['status'] == 'proposed'), len(proposed)))
    print('proposal reminders:', reminders)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('db')
    parser.add_argument('--since', default='', help='only Questions created at or after this ISO time')
    parser.add_argument('--cap', type=int, default=6, help='the most Questions one group may hold')
    args = parser.parse_args()
    every, artifacts, has_column, asked_at, reminders = load(args.db, args.since)
    # Unreleased proposals were never put to the user: they count only in the proposal lines.
    rows = [r for r in every if sent(r, has_column)]
    total = len(rows)
    coordinators = len({r['coordinator_id'] for r in rows})
    print(f'questions: {total}, coordinators with questions: {coordinators}, artifacts: {artifacts}')
    if total == 0:
        report_proposals(every, has_column, reminders)
        return
    print(f'created: {min(r["created_at"] for r in rows)} .. {max(r["created_at"] for r in rows)}')
    print('status:', dict(Counter(r['status'] for r in rows)))

    groups = Counter((r['coordinator_id'], r['asked_entry']) for r in rows)
    sizes = Counter(groups.values())
    print('group sizes (questions per ask_user call):', dict(sorted(sizes.items())))
    print('groups:', len(groups))

    # Calls made back to back by the Router in one coordinator: a sign that the cap split one set.
    by_coord = {}
    for (coord, entry), size in groups.items():
        by_coord.setdefault(coord, []).append((entry, size))
    split_runs = 0
    for entries in by_coord.values():
        entries.sort()
        for (e1, s1), (e2, _s2) in zip(entries, entries[1:]):
            if s1 == args.cap and e2 - e1 <= 2:
                split_runs += 1
    print(f'full groups ({args.cap}) followed by another group within 2 entries:', split_runs)

    for_worker = sum(1 for r in rows if r['for_worker'])
    print('asked for a Worker:', pct(for_worker, total))
    report_proposals(every, has_column, reminders)

    mentions = 0
    approvals = 0
    for r in rows:
        options = json.loads(r['options'])
        text = r['question'] + ' ' + ' '.join(o.get('name', '') + ' ' + o.get('description', '') for o in options)
        if ARTIFACT_ID.search(text):
            mentions += 1
        if is_approval(options):
            approvals += 1
    print('question or options mention an Artifact ID:', pct(mentions, total))
    print('approval questions (approve / request changes):', pct(approvals, total))

    answered = [r for r in rows if r['status'] == 'answered' and r['answer']]
    took_recommend = with_text = only_text = other_option = no_recommend = 0
    approval_answered = approval_revise = 0
    waits = []
    for r in answered:
        answer = json.loads(r['answer'])
        option = answer.get('option')
        text = (answer.get('text') or '').strip()
        options = json.loads(r['options'])
        if text:
            with_text += 1
        if not option and text:
            only_text += 1
        if not r['recommend']:
            no_recommend += 1
        elif option == r['recommend'] and not text:
            took_recommend += 1
        elif option and option != r['recommend']:
            other_option += 1
        if is_approval(options):
            approval_answered += 1
            if option and any(w in option for w in REVISE_WORDS) or (not option and text):
                approval_revise += 1
        asked = asked_at.get((r['coordinator_id'], r['asked_entry']), r['created_at'])
        waits.append((parse_time(r['status_since']) - parse_time(asked)).total_seconds() / 60)
    n = len(answered)
    print('answered:', n)
    print('  took the recommended option, no text:', pct(took_recommend, n))
    print('  chose a different option:', pct(other_option, n))
    print('  answer carries free text:', pct(with_text, n))
    print('  free text only, no option:', pct(only_text, n))
    print('  question had no recommendation:', pct(no_recommend, n))
    print('  approval questions answered:', approval_answered, 'of which asked for changes:', approval_revise)
    if waits:
        waits.sort()
        print(
            '  minutes to answer: median %.1f, p75 %.1f, p90 %.1f'
            % (statistics.median(waits), waits[int(n * 0.75)], waits[int(n * 0.9)])
        )
    print('answer keys seen:', dict(Counter(k for r in answered for k in json.loads(r['answer']).keys())))


main()
