import { describe, expect, it } from '@vibench/test-kit';
import fc from 'fast-check';
import { saidQuery } from '../src/reads.ts';
import { asReplicaItems, REPLICA_TABLES } from '../src/remote/schema.ts';
import { claude } from '../src/testing.ts';
import { running } from './support/flow.ts';
import { DEVICE, rig, sendInput } from './support/host.ts';
import { ProxyWorld } from './support/proxy.ts';

// Finding words in what the Agents of some sessions wrote (kb/plans/2026-12-22-message-search/
// worker-session-text.md): by examples on the package's own items and on the replica, for any words by property,
// and that the replica is read by the index made for it, which nothing in the results would show.

const AT = '2026-12-22T00:00:00.000Z';

describe('said: what the Agents wrote, by its words', () => {
  it('finds each passage with all the words, in either case, and nothing from tools, inputs or other sessions', async () => {
    const r = await rig();
    const one = await running(r);
    const other = await running(r, {}, 'claude-b');
    const device = r.runner.device(DEVICE);
    for (const id of [one, other]) {
      sendInput(r, id, 'look at the Proxy, qzx-asked');
      await r.settle();
      device.emitAll(id, [
        ...claude.taken(r.runner.inputId(id, 'look at the Proxy, qzx-asked')),
        claude.text('First the Proxy,\nthen the 端口.'),
        claude.toolCall('tool-1', 'Bash', { command: 'cat qzx-proxy' }),
        claude.toolResult('tool-1', 'qzx-output of the proxy'),
        claude.text('The proxy is fine.'),
        claude.result({ inputs: [r.runner.inputId(id, 'look at the Proxy, qzx-asked')], reply: 'The proxy is fine.' }),
      ]);
      await r.settle();
    }
    const texts = (ids: string[], ...words: string[]) =>
      r.sessions
        .said(ids, words)
        .sort((a, b) => a.id - b.id)
        .map(({ text }) => text);
    expect(texts([one], 'proxy')).toEqual(['First the Proxy,\nthen the 端口.', 'The proxy is fine.']);
    expect(texts([one], '端口', 'PROXY')).toEqual(['First the Proxy,\nthen the 端口.']);
    expect(texts([one], 'proxy', 'nowhere')).toEqual([]);
    for (const word of ['qzx-asked', 'qzx-proxy', 'qzx-output', '%', '_', 'assistant_text'])
      expect(texts([one], word)).toEqual([]);
    expect(texts([], 'proxy')).toEqual([]);
    expect(new Set(r.sessions.said([one], ['proxy']).map(({ sessionId }) => sessionId))).toEqual(new Set([one]));
    expect(r.sessions.said([one, other], ['proxy'])).toHaveLength(4);
    const [first] = r.sessions.said([one], ['端口']);
    const item = r.sessions.item(one, first!.id)!;
    expect(first).toEqual({ sessionId: one, id: item.id, turn: item.turn, at: item.createdAt, text: item.text });
  });

  it('the proxy finds the same in its replica, by the index', async () => {
    const w = await ProxyWorld.create();
    w.connect();
    await w.settle();
    const { db, client } = w.server;
    const row = (sessionId: string, id: number, data: object, turn: number | null = 1) => ({
      sessionId,
      id,
      kind: (data as { kind: string }).kind,
      data: data as never,
      turn,
      createdAt: AT,
      updatedAt: AT,
    });
    const word = fc.constantFrom('方案', 'aB', 'É', '"', '\\', '\n', "'", '%', '😀', 'x', ' ');
    const passage = fc.array(word, { maxLength: 12, size: 'max' }).map((parts) => parts.join(''));
    const item = fc.record({
      session: fc.constantFrom('as_1', 'as_2', 'as_3'),
      kind: fc.constantFrom('assistant_text', 'assistant_text', 'tool_call', 'user_message'),
      text: passage,
      turn: fc.option(fc.nat(3)),
    });
    const lower = (text: string) => text.replace(/[A-Z]/g, (letter) => letter.toLowerCase());
    let found = 0;
    fc.assert(
      fc.property(
        fc.array(item, { maxLength: 12, size: 'max' }),
        fc.array(fc.oneof(word, word, fc.tuple(word, word).map((parts) => parts.join(''))), { minLength: 1, maxLength: 2 }),
        fc.subarray(['as_1', 'as_2', 'as_3']),
        (items, words, sessions) => {
          db.delete(asReplicaItems).run();
          for (const [n, { session, kind, text, turn }] of items.entries())
            db.insert(asReplicaItems)
              .values(row(session, n + 1, { kind, text }, turn))
              .run();
          const expected = items.flatMap(({ session, kind, text, turn }, n) =>
            kind === 'assistant_text' &&
            sessions.includes(session) &&
            words.every((each) => lower(text).includes(lower(each)))
              ? [{ sessionId: session, id: n + 1, turn, at: AT, text }]
              : [],
          );
          const order = (a: { sessionId: string; id: number }, b: { sessionId: string; id: number }) => a.id - b.id;
          expect(w.proxy.said(sessions, words).sort(order)).toEqual(expected);
          found += expected.length;
        },
      ),
      { seed: 20261222, numRuns: 1000 },
    );
    expect(found).toBeGreaterThan(150);

    const { sql, params } = saidQuery(db, REPLICA_TABLES, ['as_1', 'as_2'], ['方案', 'ab']).toSQL();
    const explain = (how: string) => client.prepare(`${how} ${sql}`).all(...(params as string[]));
    expect(explain('EXPLAIN QUERY PLAN').map((step) => step.detail)).toEqual([
      'SEARCH as_replica_items USING INDEX as_replica_items_said (session_id=?)',
    ]);
    // The text comes out of the index: no JSON is read, so no row that does not match is.
    const functions = explain('EXPLAIN').flatMap((step) => (step.opcode === 'Function' ? [step.p4] : []));
    expect(new Set(functions)).toEqual(new Set(['lower(1)', 'instr(2)']));
  });
});
