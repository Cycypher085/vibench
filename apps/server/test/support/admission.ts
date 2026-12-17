import { expect } from '@vibench/test-kit';
import type { QueueKind } from '../../src/db/schema.ts';
import { pendingOf } from '../../src/domain/issue-sessions/queue.ts';
import { queueIssue } from '../../src/domain/issue-sessions/guards.ts';
import { history } from './issue-state.ts';
import { loadFixture } from './fixtures.ts';
import { bench, create, holding, planned, SELECTION, turnEnds, type Bench } from './queue.ts';

export async function withAttachment(b: Bench) {
  const response = await fetch(b.server.url + '/api/attachments?name=note.txt', {
    method: 'POST',
    headers: b.server.api.headers(),
    body: 'first',
  });
  expect(response.status).toBe(201);
  return { attachments: [((await response.json()) as { upload: { id: string } }).upload.id] };
}

async function enqueue(b: Bench, kind: QueueKind): Promise<string> {
  const input = await withAttachment(b);
  if (kind === 'start') return (await create(b, { ...input, start: true })).body.issue.id;
  if (kind === 'merge') {
    const status = loadFixture<{ payload: Record<string, unknown> }>('result.worktree.status.ok').payload;
    b.dispatcher.on('worktree.status', (c) => ({
      kind: 'result',
      name: c.name,
      ok: true,
      payload: { ...status, ahead: 1, integrated: false },
    }));
    const { id, run } = await holding(b, { ...input, workspace: 'worktree' });
    await turnEnds(b.dispatcher, run.session.id);
    await b.server.api.post('/api/issues/' + id + '/accept');
    await b.server.api.post('/api/issues/' + id + '/merge', { ...SELECTION, queue: true });
    return id;
  }
  const { issue, path } = await planned(b, input);
  if (kind === 'execute') await b.server.api.post(path + '/execute', { queue: true });
  else
    await b.server.api.post('/api/issues/' + issue.id + '/sessions', {
      ...SELECTION,
      name: '返工',
      goal: '补测试',
      templateId: 'blank',
      prompt: '补测试',
      writesCode: true,
      queue: true,
      interrupt: true,
    });
  return issue.id;
}

export type Entry = 'pump' | 'now';

export function counts(b: Bench) {
  const n = (name: 'session.start' | 'session.stop' | 'sessions.send' | 'attachment.stat' | 'attachment.write') =>
    b.dispatcher.commandsNamed(name).length;
  return {
    starts: n('session.start'),
    stops: n('session.stop'),
    sends: n('sessions.send'),
    stats: n('attachment.stat'),
    writes: n('attachment.write'),
  };
}

export async function waiting(kind: QueueKind, entry: Entry) {
  const b = await bench();
  const { issueSessions: service, queuePump } = b.server.runtime;
  // Drive the pump's own entry point once, with no debounce or fallback round racing this test.
  queuePump.close();
  const holder = await holding(b);
  b.server.clock.freeze();
  const id = await enqueue(b, kind);
  const row = pendingOf(b.db, id)!;
  expect(row).toMatchObject({ kind });
  if (entry === 'pump') {
    await turnEnds(b.dispatcher, holder.run.session.id);
    await service.releaseMainBranch(holder.id);
  }
  const before = counts(b);
  const admit = async () => (entry === 'pump' ? service.admitHead(id) : service.runQueuedNow(id));
  return { b, service, id, before, row, admit };
}

// Freeze the actual selection lookup, even on a directory cache hit. One instance per test.
export function pauseSelection(b: Bench) {
  const directory = b.server.runtime.issueSessions['options'].directory;
  const list = directory.list.bind(directory);
  const reached = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  directory.list = async (...args) => {
    directory.list = list;
    const result = await list(...args);
    reached.resolve();
    await gate.promise;
    return result;
  };
  return { reached: reached.promise, resume: () => gate.resolve(), fail: (e: Error) => gate.reject(e) };
}

// Same payload, same millisecond and even the same SQLite rowid. Only the queued activity is new.
export function requeue({ b, row, id }: Awaited<ReturnType<typeof waiting>>) {
  const last = () => history(b.server, id).run.findLast(a => a.kind === 'queued')!.id;
  const oldId = last();
  b.server.runtime.bus.publish(b.db.transaction(tx =>
    queueIssue(tx, id, row, row.payload, row.userId, row.createdAt),
  ));
  expect(last()).not.toBe(oldId);
  expect(pendingOf(b.db, id)).toEqual(row);
}

export function outcomes(b: Bench, id: string) {
  return history(b.server, id).run.filter(a => a.kind === 'dequeued').map(a => a.data);
}

export function launched(b: Bench, id: string, before: ReturnType<typeof counts>, kind: QueueKind, entry: Entry) {
  expect(outcomes(b, id)).toEqual([{ kind, outcome: 'started', ...(entry === 'now' && { bypass: true }) }]);
  expect(counts(b)).toEqual({
    starts: before.starts + 1, sends: before.sends + 1, stats: before.stats + 1,
    // Accept already stopped the worktree session before it entered pending_merge.
    stops: before.stops + (kind === 'execute' || kind === 'session' ? 1 : 0),
    writes: before.writes + (kind === 'start' ? 1 : 0),
  });
}
