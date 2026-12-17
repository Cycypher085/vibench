import { describe, expect, it } from '@vibench/test-kit';
import { claude } from '../src/testing.ts';
import { eventsOf, running, turn, working } from './support/flow.ts';
import { AUTO, DEVICE, openSession, rig, sendInput, type Rig } from './support/host.ts';
import { answer, ask, cancelled, reply, request, requestOf } from './support/requests.ts';

// Releasing a session's process (issue-on-sessions.md 问题 2「空闲释放」): by its idle time, or by its user
// (release(), whenever it may be released). The conditions are the server's releaseBlocker's, as the table there
// sorts them; the end is released, and its line says who paused it (pausedBy) and after how long (idleMinutes),
// as the old module wrote it.

const MINUTE = 60_000;
const LIMIT = 60 * MINUTE;

function stops(r: Rig, id: string): number {
  return r.runner.of('stop', id).length;
}

function pausedLine(r: Rig, id: string) {
  return r.sessions.items(id, { limit: 500 }).items.filter((item) => item.kind === 'session_interrupted');
}

async function quiet(r: Rig, options: Parameters<typeof running>[1] = {}): Promise<string> {
  // An Issue's session: its pause has a line of its own (policy.statusItems).
  const id = await running(r, { autoInput: AUTO, ...options, policy: { statusItems: true, ...options.policy } });
  await turn(r, id, 'one');
  return id;
}

function release(r: Rig, id: string): void {
  r.db.transaction((tx) => r.sessions.release(tx, id));
}

describe('the release by its user', () => {
  it('goes at once, whatever the idle time; the end is released, its line paused by manual without minutes', async () => {
    const r = await rig({ idleTimeoutMs: LIMIT });
    const id = await quiet(r);
    release(r, id);
    await r.settle();
    expect(stops(r, id)).toBe(1);
    expect(r.sessions.get(id)?.release).toMatchObject({ cause: 'manual' });
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.settle();
    expect(eventsOf(r, 'ended')).toMatchObject([{ reason: 'released', lastEnd: { wasWorking: false } }]);
    expect(pausedLine(r, id)).toEqual([expect.objectContaining({ reason: 'paused', pausedBy: 'manual' })]);
    expect(pausedLine(r, id)[0]).not.toHaveProperty('idleMinutes');
    expect(r.sessions.get(id)?.release).toBeNull();
  });

  it('is refused when the session may not be released (at work), and changes nothing', async () => {
    const r = await rig();
    const id = await running(r);
    await working(r, id, 'one');
    expect(() => release(r, id)).toThrow(expect.objectContaining({ code: 'session_not_idle' }));
    await r.settle();
    expect(stops(r, id)).toBe(0);
  });

  it('an unknown session: not_found; one already being released: nothing more', async () => {
    const r = await rig();
    expect(() => release(r, 'nope')).toThrow(expect.objectContaining({ code: 'not_found' }));
    const id = await quiet(r);
    release(r, id);
    release(r, id);
    await r.settle();
    expect(stops(r, id)).toBe(1);
  });
});

describe('the release by idle time', () => {
  it('its line: paused by idle, after the limit in minutes, as the old module wrote it', async () => {
    const r = await rig({ idleTimeoutMs: LIMIT });
    const id = await quiet(r);
    await r.tick(LIMIT);
    expect(r.sessions.get(id)?.release).toMatchObject({ cause: 'idle', minutes: 60 });
    r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
    await r.settle();
    expect(pausedLine(r, id)).toEqual([
      expect.objectContaining({ kind: 'session_interrupted', reason: 'paused', pausedBy: 'idle', idleMinutes: 60 }),
    ]);
  });

  it("a session waiting for its user's answer is not at work: it is released, its question waits on, detached", async () => {
    const r = await rig({ idleTimeoutMs: LIMIT });
    const id = openSession(r, { launch: { requests: 'ask' }, autoInput: AUTO });
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started());
    sendInput(r, id, 'one');
    await r.settle();
    ask(r, id, 'req-q');
    await r.settle();
    await r.tick(LIMIT + 15_000);
    expect(stops(r, id)).toBe(1);
    r.runner.device(DEVICE).emitAll(id, [cancelled('req-q', 'stopped'), claude.ended('stopped')]);
    await r.settle();
    expect(eventsOf(r, 'ended')).toMatchObject([{ reason: 'released', lastEnd: { wasWorking: false } }]);
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'pending', detached: true });
    expect(r.sessions.get(id)?.recovering).toBe(false);
  });

  it("an answer given while the release is under way waits for its outcome: the stop ends the process, the answer goes as its message, never natively", async () => {
    const r = await rig({ idleTimeoutMs: LIMIT });
    const id = openSession(r, { launch: { requests: 'ask' }, autoInput: AUTO });
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started());
    sendInput(r, id, 'one');
    await r.settle();
    ask(r, id, 'req-q');
    await r.settle();
    await r.tick(LIMIT + 15_000);
    expect(stops(r, id)).toBe(1);

    const given = reply({ behavior: 'allow', updatedInput: {} });
    answer(r, id, 'req-q', given);
    await r.settle();
    expect(r.runner.of('answer', id)).toEqual([]);

    r.runner.device(DEVICE).emitAll(id, [cancelled('req-q', 'stopped'), claude.ended('stopped')]);
    await r.settle();
    expect(r.runner.of('answer', id)).toEqual([]);
    expect(r.runner.of('start')).toHaveLength(2);
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    expect(r.runner.of('send').map((command) => (command.payload as { inputId: string }).inputId)).toContain(
      given.inputId,
    );
    expect(requestOf(r, id, 'req-q')).toMatchObject({ state: 'answered' });
  });

  // Each condition of the table (issue-on-sessions.md 问题 2「空闲释放」) that is new to the package holds it.
  const HELD: [string, (r: Rig, id: string) => void | Promise<void>][] = [
    [
      'the Agent never reported its session id',
      (r, id) => {
        r.client.prepare('update as_sessions set agent_session_id = null where id = ?').run(id);
      },
    ],
    [
      'a compaction under way',
      (r, id) => {
        r.client
          .prepare(`update as_sessions set compacting = '{"since":"2026-12-01T10:00:00.000Z"}' where id = ?`)
          .run(id);
      },
    ],
    [
      'an input whose delivery is unknown',
      (r, id) => {
        sendInput(r, id, 'two');
        r.client
          .prepare(
            `update as_items set delivery = 'unknown' where session_id = ? and kind = 'user_message' and delivery = 'queued'`,
          )
          .run(id);
      },
    ],
  ];
  for (const [name, hold] of HELD)
    it(`held: ${name}`, async () => {
      const r = await rig({ idleTimeoutMs: LIMIT });
      const id = await quiet(r);
      await hold(r, id);
      await r.tick(2 * LIMIT);
      expect(stops(r, id)).toBe(0);
      expect(() => release(r, id)).toThrow(expect.objectContaining({ code: 'session_not_idle' }));
    });

  it('held: a permission waits for its user', async () => {
    const r = await rig({ idleTimeoutMs: LIMIT });
    const id = openSession(r, { launch: { requests: 'ask' } });
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    r.runner.next('answer', { ok: false, error: { code: 'agent_error', message: 'no' } });
    r.runner.device(DEVICE).emitAll(id, [claude.toolCall('tu_w', 'Write'), request('req-w', 'Write', {}, 'tu_w')]);
    await r.settle();
    await r.tick(2 * LIMIT);
    expect(stops(r, id)).toBe(0);
  });

  it('held: an answer whose delivery is unknown', async () => {
    const r = await rig({ idleTimeoutMs: LIMIT });
    const id = openSession(r, { launch: { requests: 'ask' } });
    await r.settle();
    r.runner.device(DEVICE).emit(id, claude.started());
    await r.settle();
    ask(r, id, 'req-q');
    await r.settle();
    r.runner.next('answer', { ok: false, error: { code: 'command_timeout', message: 'no answer' } });
    answer(r, id, 'req-q', reply({ behavior: 'allow', updatedInput: {} }));
    await r.settle();
    expect(requestOf(r, id, 'req-q').answerDelivery).toBe('unknown');
    await r.tick(2 * LIMIT);
    expect(stops(r, id)).toBe(0);
  });
});
