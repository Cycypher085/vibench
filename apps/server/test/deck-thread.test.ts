import { crdCoordinators, crdEntries, crdWorkerSessions } from '@vibench/coordinator';
import { expect, it } from '@vibench/test-kit';
import { eq } from 'drizzle-orm';
import { workerMessageExample } from '../../../packages/http/test/fixtures/deck.ts';
import { coordinatorMeta, deckStartMetadata, entryPreview, entryView } from '../src/domain/coordinator-views.ts';
import { createDeckIssue } from '../src/domain/deck/issue-writes.ts';
import { deckStartIssues, linkDeckIssues } from '../src/domain/deck/relations.ts';
import { at, seedCoordinator } from './support/deck-link.ts';
import { bench } from './support/queue.ts';

it('旧 features 缺键按开启读，显式关闭保留，其余非布尔键不透出', async () => {
  const { db, project, server } = await bench();
  const api = server.runtime.coordinator.coordinators;
  seedCoordinator(db, project.id, 'c');
  const row = db.select().from(crdCoordinators).get()!;
  expect(coordinatorMeta(api, row).features).toEqual({
    notify_router: false,
    worker_messages: true,
    quota_alerts: true,
  });
  expect(
    coordinatorMeta(api, { ...row, features: { notify_router: false, quota_alerts: false, other: true, secret: 'value' } })
      .features,
  ).toEqual({ notify_router: false, worker_messages: true, quota_alerts: false, other: true });
});

it('历史页长首条与全文保留完整标签和偏移，手写相同前缀、旧 Thread 和回合中通知不附标签', async () => {
  const { db, project, server } = await bench();
  const api = server.runtime.coordinator.coordinators;
  const id = seedCoordinator(db, project.id, 'c').coordinatorId;
  const ids = ['甲', '乙'].map(
    (title) => createDeckIssue(db, { projectId: project.id, title, description: '' }, 'user', new Date(at)).issue.id,
  );
  const refs = deckStartIssues(db, project.id, ids.reverse());
  const prefix = 'Work on #2, #1.';
  const text = prefix + '\n\n  ' + '🌏'.repeat(20000) + '\n';
  const offsets = { firstSeq: 2, prefixEnd: prefix.length, userTextStart: prefix.length + 2 };
  const metadata = { ...offsets, issues: refs.map(({ id, number, title }) => ({ id, number, title })) };
  db.insert(crdEntries)
    .values(
      [1, 2, 3].map((seq) => ({
        coordinatorId: id,
        seq,
        at,
        kind: 'user.message' as const,
        from: 'user',
        to: 'router',
        links: [],
        content: { text },
      })),
    )
    .run();
  const old = api.entry(id, 2)!;
  expect(entryPreview(api, old, deckStartMetadata(db, id))).not.toHaveProperty('deckStart');
  linkDeckIssues(db, id, refs, offsets, at);
  const start = deckStartMetadata(db, id);
  const page = server.runtime.coordinator.thread(id, { before: 3, limit: 1 });
  expect(page.hasAfter).toBe(true);
  const preview = page.entries[0]!;
  expect(preview).toMatchObject({ truncated: true, deckStart: metadata });
  expect(preview.content).not.toEqual({ text });
  expect(server.runtime.coordinator.entry(id, 2).entry).toMatchObject({ content: { text }, deckStart: metadata });
  for (const seq of [1, 3]) expect(entryPreview(api, api.entry(id, seq)!, start)).not.toHaveProperty('deckStart');

  const sample = workerMessageExample();
  db.insert(crdWorkerSessions)
    .values({ coordinatorId: id, name: sample.from, sessionId: sample.session.id, n: 1, startedAt: at })
    .run();
  const { seq, kind, from, to, expects, links, turn, content } = sample;
  db.insert(crdEntries)
    .values({
      coordinatorId: id,
      seq,
      kind,
      from,
      to,
      expects,
      links,
      turn,
      content,
      at: sample.at,
      sessionId: sample.session.id,
    })
    .run();
  expect(entryPreview(api, api.entry(id, seq)!, start)).toEqual(sample);
  db.update(crdEntries).set({ inBatch: 2 }).where(eq(crdEntries.seq, seq)).run();
  const sent = api.entry(id, seq)!;
  expect(entryView(api, sent, undefined, start)).toEqual(workerMessageExample(2));
  const long = { ...sent, content: { text } };
  expect(entryPreview(api, long, start)).toMatchObject({ kind, truncated: true, session: sample.session, turn });
  expect(entryView(api, long, undefined, start)).toEqual({ ...workerMessageExample(2), content: { text } });
});
