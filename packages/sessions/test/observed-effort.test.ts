import { describe, expect, it } from '@vibench/test-kit';
import { claude, codex } from '../src/testing.ts';
import { running, turn } from './support/flow.ts';
import { AUTO, DEVICE, openSession, rig, sendInput, type Rig } from './support/host.ts';

// The effort the Agent says it runs at (kb/plans/2026-12-16-title-menu-config/index.md): with none configured the
// Agent picks one, and only its own answer at the start tells which.

const effortOf = (r: Rig, id: string) => r.sessions.get(id)?.observedEffort;

describe('observedEffort', () => {
  it('is what the start said, apart from the effort asked for', async () => {
    const r = await rig();
    const id = openSession(r);
    await r.settle();
    expect(effortOf(r, id)).toBeNull();
    r.runner.device(DEVICE).emit(id, claude.started({ effort: 'medium' }));
    await r.settle();
    expect(r.sessions.get(id)).toMatchObject({ effort: null, observedEffort: 'medium' });
    await turn(r, id, 'one');
    expect(effortOf(r, id)).toBe('medium');
  });

  it('the next start says it anew; one that does not know clears it', async () => {
    const limit = 60_000;
    const r = await rig({ idleTimeoutMs: limit });
    const id = await running(r, { autoInput: AUTO });
    const again = async (effort?: string) => {
      await r.tick(limit);
      r.runner.device(DEVICE).emit(id, claude.ended('stopped'));
      await r.settle();
      sendInput(r, id, 'go on');
      await r.settle();
      r.runner.device(DEVICE).emit(id, claude.started(effort ? { effort } : {}));
      await r.settle();
      r.runner.device(DEVICE).emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'go on')], reply: 'done' }));
      await r.settle();
    };
    expect(effortOf(r, id)).toBeNull();
    await again('high');
    expect(effortOf(r, id)).toBe('high');
    await again();
    expect(effortOf(r, id)).toBeNull();
  });

  it('Codex says it too', async () => {
    const r = await rig();
    const id = openSession(r, { agent: 'codex', model: 'gpt-5.5', effort: 'high' });
    await r.settle();
    r.runner.device(DEVICE).emit(id, codex.started({ effort: 'high' }));
    await r.settle();
    expect(effortOf(r, id)).toBe('high');
  });
});
