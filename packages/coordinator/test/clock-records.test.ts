import { describe, expect, it } from '@vibench/test-kit';
import { entryText } from '../src/composer/batch.ts';
import type { EntryRow } from '../src/schema.ts';
import type { ClockRecordContent, WorkerStalledContent } from '../src/types.ts';

// The records the clocks write as the Router reads them in a batch (kb/plans/coordinator/clocks-and-recovery.md
// 「四种系统记录」), verbatim: fixed records through entryText. Recorded with
// `VIBENCH_UPDATE_SNAPSHOTS=1 pnpm test test/clock-records.test.ts`; read the diff before committing.

const AT = '2026-12-01T11:13:00.000Z';

function record(content: ClockRecordContent, at = AT): EntryRow {
  return {
    coordinatorId: 'crd_1',
    seq: 9,
    at,
    kind: 'system.event',
    from: 'system',
    to: null,
    expects: 'act',
    links: [],
    content: { ...content },
    inBatch: null,
    byBatch: null,
    byAttempt: null,
    inputSession: null,
    inputId: null,
    sessionId: null,
    turn: null,
    rejected: false,
    source: null,
    held: null,
    heldDetail: null,
    filesCheckedAt: null,
  };
}

const stalled: WorkerStalledContent = {
  event: 'worker_stalled',
  worker: 'builder',
  session: 2,
  line: 'silent',
  count: 1,
  since: '2026-12-01T11:00:00.000Z',
  lastOutputAt: '2026-12-01T11:00:00.000Z',
  activity: 'Bash: pnpm test',
  usedTokens: 48_200,
  tasks: ['T2', 'T5'],
  backgroundOnly: false,
};

const RECORDS: [string, EntryRow][] = [
  [
    'reminder_due, one reminder',
    record({
      event: 'reminder_due',
      reminders: [{ id: 'R1', dueAt: AT, text: 'Check CI' }],
    }),
  ],
  [
    'reminder_due, several reminders',
    record({
      event: 'reminder_due',
      reminders: [
        { id: 'R3', dueAt: '2026-12-01T11:11:00.000Z', text: 'Check the deploy' },
        { id: 'R2', dueAt: '2026-12-01T11:12:00.000Z', text: 'Read the report' },
      ],
    }),
  ],
  ['worker_stalled, no output', record(stalled)],
  [
    'worker_stalled, no output, its turn over, told the third time, nothing known',
    record({
      ...stalled,
      count: 3,
      backgroundOnly: true,
      lastOutputAt: null,
      activity: null,
      usedTokens: null,
      tasks: [],
    }),
  ],
  ['worker_stalled, a long turn', record({ ...stalled, line: 'turn', since: '2026-12-01T10:00:00.000Z' })],
  [
    'worker_stalled, background tasks long after the turn',
    record({ ...stalled, line: 'turn', since: '2026-12-01T10:00:00.000Z', backgroundOnly: true, count: 2 }),
  ],
  [
    'worker_idle',
    record({ event: 'worker_idle', worker: 'reviewer', since: '2026-12-01T10:58:30.000Z', tasks: ['T3'] }),
  ],
  [
    'conversation_idle',
    record({ event: 'conversation_idle', worker: 'notes', since: '2026-12-01T10:30:00.000Z', tasks: [] }),
  ],
  [
    'quiet, the first time',
    record({
      event: 'quiet',
      count: 1,
      tasks: [
        { id: 'T1', status: 'submitted' },
        { id: 'T2', status: 'todo' },
      ],
      workers: [],
    }),
  ],
  [
    'quiet, again, Workers left idle',
    record({
      event: 'quiet',
      count: 2,
      tasks: [{ id: 'T2', status: 'doing' }],
      workers: [
        { name: 'builder', state: 'idle' },
        { name: 'reviewer', state: 'error' },
      ],
    }),
  ],
];

describe('the clocks’ records as the Router reads them', () => {
  it('verbatim', async () => {
    const text = RECORDS.map(([name, entry]) => `### ${name}\n${entryText(entry)}`).join('\n\n');
    await expect(`${text}\n`).toMatchFileSnapshot('./messages/clock-records.txt');
  });
});
