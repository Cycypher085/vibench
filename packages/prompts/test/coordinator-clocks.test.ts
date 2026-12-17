import { describe, expect, it } from '@vibench/test-kit';
import { composeBoardList, quietText, spanText, workerIdleText, workerStalledText } from '../src/index.ts';

// The clocks' records as the Router reads them (coordinator/clocks.ts, 10b): structure and branches only;
// the wording is guarded by the coordinator package's verbatim snapshots (test/messages/clock-records.txt).

const stalled = {
  worker: 'builder',
  session: 2,
  line: 'silent' as const,
  count: 1,
  since: '2026-12-01T10:00:00.000Z',
  lastedMs: 13 * 60_000,
  lastOutputAt: null,
  activity: null,
  usedTokens: null,
  tasks: [],
  backgroundOnly: false,
};

describe('the clocks’ records', () => {
  it('a span: whole minutes, then hours and minutes', () => {
    expect([0, 59_999, 60_000, 61 * 60_000, 120 * 60_000, 121 * 60_000].map(spanText)).toEqual([
      '0 minutes',
      '0 minutes',
      '1 minute',
      '1 hour 1 minute',
      '2 hours',
      '2 hours 1 minute',
    ]);
  });

  it('a stall: which line and how long; a long turn is said to run, not to have stopped', () => {
    expect(workerStalledText(stalled)).toContain('no output for 13 minutes');
    const turn = workerStalledText({ ...stalled, line: 'turn' });
    expect(turn).toContain('has been running for 13 minutes');
    expect(turn).not.toContain('no output');
    expect(workerStalledText({ ...stalled, line: 'turn', backgroundOnly: true })).toContain(
      'background tasks are still running',
    );
    expect(workerStalledText({ ...stalled, backgroundOnly: true })).toContain('only background tasks');
  });

  it('a stall: what is not known says so; a reminder again says which', () => {
    expect(workerStalledText(stalled)).toMatch(/Last output: none.*step: unknown.*Tokens used: unknown.*Tasks: none/);
    const known = workerStalledText({
      ...stalled,
      lastOutputAt: 'then',
      activity: 'Bash',
      usedTokens: 900,
      tasks: ['T1', 'T3'],
      count: 3,
    });
    expect(known).toMatch(/Last output: then.*step: Bash.*Tokens used: 900.*Tasks: T1, T3/);
    expect(known).toContain('reminder 3');
    expect(workerStalledText(stalled)).not.toContain('reminder');
  });

  it('idle: how long and its Tasks', () => {
    expect(workerIdleText({ worker: 'builder', since: 's', lastedMs: 11 * 60_000, tasks: ['T2'] })).toMatch(
      /builder.*idle for 11 minutes.*Tasks: T2/,
    );
  });

  it('a list of Workers says a stall only for a stalled one', () => {
    const row = {
      name: 'a',
      role: null,
      tasks: [],
      cwd: '/w',
      agent: 'claude',
      model: null,
      status: 'active',
      state: { state: 'working' },
    };
    expect(composeBoardList({ kind: 'workers', rows: [row] }).text).not.toContain('stalled');
    const list = composeBoardList({
      kind: 'workers',
      rows: [{ ...row, stalled: { line: 'silent', since: 's' } }],
    }).text;
    expect(list).toContain('stalled: no output since s');
  });

  it('quiet: the Tasks not done and the Workers; again, which time', () => {
    const first = quietText({ count: 1, tasks: [{ id: 'T2', status: 'todo' }], workers: [] });
    expect(first).toMatch(/Not done: T2 \(todo\)\.\nActive Workers: none\./);
    expect(first).not.toContain('reminder 1');
    const again = quietText({ count: 3, tasks: [{ id: 'T2', status: 'todo' }], workers: [{ name: 'a', state: 'idle' }] });
    expect(again).toContain('reminder 3');
    expect(again).toContain('Active Workers: a (idle).');
  });
});
