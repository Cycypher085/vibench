import { describe, expect, it } from '@vibench/test-kit';
import { claude, codex } from '../src/testing.ts';
import { loadFixture } from './support/fixtures.ts';
import { DEVICE, openSession, rig, sendInput } from './support/host.ts';
import { play, turnsOf } from './support/play.ts';

// Criteria 3, 4 and 11 (kb/plans/coordinator/sessions-package.md): which turn handled which input,
// how a turn ended and what its reply was, from the recorded native sequences. The expectations are
// written by hand from the recordings (test/fixtures/*.json, their note says what happened).

describe('claude: the turn lists its inputs', () => {
  it('an input that joined the running turn is in that turn’s end with the first, neither inferred', async () => {
    const r = await rig();
    const { inputs } = await play(r, 'claude-mid-turn');
    const [turn, ...more] = turnsOf(r.taken);
    expect(more).toEqual([]);
    expect(turn).toMatchObject({
      turn: 1,
      inputs: [inputs.a, inputs.b],
      inferred: [],
      unattributed: [],
      outcome: 'completed',
    });
  });

  it('an input left for the next turn is delivered after its receipt, absent from the first turn’s end, in the second’s', async () => {
    const r = await rig();
    const { sessionId, inputs } = await play(r, 'claude-two-at-once', {
      // Up to the first result: B's receipt has come, its turn has not.
      until: (step) => step === firstResultStep('claude-two-at-once') + 1,
    });
    expect(r.sessions.input(sessionId, inputs.b!)).toMatchObject({ delivery: 'delivered', turn: null });
    const [first] = turnsOf(r.taken);
    expect(first).toMatchObject({ turn: 1, inputs: [inputs.a], inferred: [] });
  });

  it('two inputs sent while idle: two turns, each with its own', async () => {
    const r = await rig();
    const { inputs } = await play(r, 'claude-two-at-once');
    expect(turnsOf(r.taken).map((turn) => [turn.turn, turn.inputs, turn.inferred, turn.reply])).toEqual([
      [1, [inputs.a], [], 'ALPHA'],
      [2, [inputs.b], [], 'BETA'],
    ]);
  });

  it('a turn that fails at once: its input, the error, its text, no reply', async () => {
    const r = await rig();
    const { inputs } = await play(r, 'claude-error');
    const [turn] = turnsOf(r.taken);
    expect(turn).toMatchObject({ inputs: [inputs.a], inferred: [], outcome: 'error', reply: '', hasReply: false });
    expect(turn!.error).toMatch(/model/i);
  });

  it('the turn claude opens after a background task lists nothing and takes no input', async () => {
    const r = await rig();
    const { inputs } = await play(r, 'claude-background');
    expect(turnsOf(r.taken).map((turn) => [turn.turn, turn.inputs, turn.inferred, turn.unattributed])).toEqual([
      [1, [inputs.a], [], []],
      [2, [], [], []],
    ]);
  });
});

describe('inferred: Codex, and claude results without a list', () => {
  it('Codex: one turn, one input, marked inferred', async () => {
    const r = await rig();
    const { inputs } = await play(r, 'codex-turns');
    expect(turnsOf(r.taken).map((turn) => [turn.turn, turn.inputs, turn.inferred])).toEqual([
      [1, [inputs.a], [inputs.a]],
      [2, [inputs.b], [inputs.b]],
    ]);
  });

  it('Codex: the turn ends before the receipt of turn/start: the same', async () => {
    const r = await rig();
    const id = openSession(r, { agent: 'codex', observeGit: false });
    await r.settle();
    const device = r.runner.device(DEVICE);
    device.emit(id, codex.started());
    await r.settle();
    r.runner.hold('send');
    const input = sendInput(r, id, 'go');
    await r.settle();
    device.emitAll(id, codex.turn({ reply: 'done' }));
    await r.settle();
    r.runner.release('send');
    await r.settle();
    expect(turnsOf(r.taken)[0]).toMatchObject({ inputs: [input], inferred: [input], reply: 'done', hasReply: true });
    expect(r.sessions.input(id, input)).toMatchObject({ delivery: 'delivered', turn: 1, inferred: true });
  });

  it('Codex: interrupted, then a new input: the interrupted turn does not take it', async () => {
    const r = await rig();
    const { inputs, interrupts } = await play(r, 'codex-interrupt');
    expect(interrupts).toEqual(['turn']);
    expect(turnsOf(r.taken).map((turn) => [turn.turn, turn.outcome, turn.inputs, turn.reply])).toEqual([
      [1, 'interrupted', [inputs.a], ''],
      [2, 'completed', [inputs.b], 'AFTER'],
    ]);
  });

  it('two inputs handed over and nobody’s: none listed, both unattributed, never attributed later', async () => {
    const r = await rig();
    const id = openSession(r, { agent: 'codex', observeGit: false });
    await r.settle();
    const device = r.runner.device(DEVICE);
    device.emit(id, codex.started());
    const one = sendInput(r, id, 'one');
    const two = sendInput(r, id, 'two');
    await r.settle();
    device.emitAll(id, codex.turn({ turnId: 't1', reply: 'R1' }));
    device.emitAll(id, codex.turn({ turnId: 't2', reply: 'R2' }));
    await r.settle();
    expect(turnsOf(r.taken).map((turn) => [turn.inputs, turn.inferred, turn.unattributed])).toEqual([
      [[], [], [one, two]],
      [[], [], []],
    ]);
    expect(r.sessions.input(id, one)).toMatchObject({ turn: null, unattributed: true });
  });

  it('claude, a result without user_message_uuids and one candidate: inferred', async () => {
    const r = await rig();
    const id = openSession(r, { observeGit: false });
    await r.settle();
    const device = r.runner.device(DEVICE);
    device.emit(id, claude.started());
    const input = sendInput(r, id, 'go');
    await r.settle();
    device.emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, 'go')], listInputs: false, reply: 'ok' }));
    await r.settle();
    expect(turnsOf(r.taken)[0]).toMatchObject({ inputs: [input], inferred: [input] });
  });

  it('claude, an empty list: no input, and the delivered one stays a candidate', async () => {
    const r = await rig();
    const id = openSession(r, { observeGit: false });
    await r.settle();
    const device = r.runner.device(DEVICE);
    device.emit(id, claude.started());
    const input = sendInput(r, id, 'go');
    await r.settle();
    device.emit(id, claude.result({ inputs: [], reply: 'other' }));
    device.emit(id, claude.result({ inputs: [r.runner.inputId(id, 'go')], reply: 'mine' }));
    await r.settle();
    expect(turnsOf(r.taken).map((turn) => [turn.inputs, turn.reply])).toEqual([
      [[], 'other'],
      [[input], 'mine'],
    ]);
  });
});

describe('the reply (criterion 11)', () => {
  it('several paragraphs; talk, a tool, one line: the result’s text', async () => {
    const r = await rig();
    await play(r, 'claude-replies');
    expect(turnsOf(r.taken).map((turn) => [turn.reply, turn.hasReply])).toEqual([
      ['FINAL-LINE', true],
      ['ALPHA PARAGRAPH\n\nBETA PARAGRAPH\n\nGAMMA PARAGRAPH', true],
    ]);
  });

  it('a turn without any text: empty, and no final reply', async () => {
    const r = await rig();
    const { interrupts } = await play(r, 'claude-interrupt-early');
    expect(interrupts).toEqual(['turn']);
    expect(turnsOf(r.taken).map((turn) => [turn.outcome, turn.reply, turn.hasReply])).toEqual([
      ['interrupted', '', false],
    ]);
  });

  it('Codex without final_answer: the last agentMessage', async () => {
    const r = await rig();
    await play(r, 'codex-no-phase');
    expect(turnsOf(r.taken).map((turn) => [turn.reply, turn.hasReply])).toEqual([
      ['coordinator status: all quiet', true],
    ]);
  });

  it('Codex: a final answer is not replaced by a later message without a phase', async () => {
    const r = await rig();
    const id = openSession(r, { agent: 'codex', observeGit: false });
    await r.settle();
    const device = r.runner.device(DEVICE);
    device.emit(id, codex.started());
    sendInput(r, id, 'go');
    await r.settle();
    device.emitAll(id, [
      codex.turnStarted(),
      codex.agentMessage('THE ANSWER', 'final_answer'),
      codex.agentMessage('a later word', undefined),
      codex.turnCompleted(),
    ]);
    await r.settle();
    expect(turnsOf(r.taken)[0]).toMatchObject({ reply: 'THE ANSWER', hasReply: true });
  });

  it('Codex with phases: the final answer, not the commentary', async () => {
    const r = await rig();
    await play(r, 'codex-turns');
    expect(turnsOf(r.taken)[0]).toMatchObject({ reply: 'coordinator status: all quiet', hasReply: true });
  });
});

// Review R5: an input reported as nobody's is attributed once, to nobody: a later turn's list does not
// take it either.
describe('inputs once reported as nobody’s', () => {
  it('a later claude result lists one of them: in no turn’s inputs, still nobody’s', async () => {
    const r = await rig();
    const id = openSession(r, { observeGit: false });
    await r.settle();
    const device = r.runner.device(DEVICE);
    device.emit(id, claude.started());
    const one = sendInput(r, id, 'one');
    const two = sendInput(r, id, 'two');
    await r.settle();
    const [a, b] = [r.runner.inputId(id, 'one'), r.runner.inputId(id, 'two')];
    device.emitAll(id, [...claude.taken(a), ...claude.taken(b), claude.text('both'), claude.result({ reply: 'both' })]);
    await r.settle();
    device.emitAll(id, [claude.text('again'), claude.result({ inputs: [b], reply: 'again' })]);
    await r.settle();
    expect(turnsOf(r.taken).map((turn) => [turn.turn, turn.inputs, turn.unattributed])).toEqual([
      [1, [], [one, two]],
      [2, [], []],
    ]);
    expect(r.sessions.input(id, two)).toMatchObject({ turn: null, unattributed: true, delivery: 'delivered' });
  });
});

function firstResultStep(name: Parameters<typeof loadFixture>[0]): number {
  return loadFixture(name).steps.findIndex(
    (step) => 'event' in step && (step.event.payload.message as { type?: string } | undefined)?.type === 'result',
  );
}
