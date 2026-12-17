import { describe, expect, it } from '@vibench/test-kit';
import type { AgentId } from '@vibench/protocol';
import {
  attributionProblems,
  resumedClaudeWork,
  type InputRecord,
  mcpProblems,
  type McpRecord,
  type TurnRecord,
} from '../src/cli/sessions-real-checks.ts';

// The checks sessions-real.ts runs on what a run recorded (review R17, R18, R26). The examples are the
// records of a real run (tmp/…/evidence/p3/real/rework-b, claude 28/28 and codex 25/25), as recorded and
// broken the way the R17/R18 proof broke them: a broken record must fail, or the check is always true again.

describe('work in the native transcript after Continue.', () => {
  const user = (content: string) => ({ type: 'user', message: { content } });
  const assistant = (block: Record<string, unknown>) => ({ type: 'assistant', message: { content: [block] } });
  const tool = assistant({ type: 'tool_use', name: 'mcp__coordinator__status_read' });
  const reply = assistant({ type: 'text', text: 'SECRET' });
  const opener = user('original instruction');
  const resume = user('Continue.');
  const check = (...lines: unknown[]) =>
    resumedClaudeWork(lines.map((line) => JSON.stringify(line)).join('\n'), 'original instruction', 'Continue.', 'SECRET');

  it('requires the original exactly once and a tool call followed by its reply after the only resume input', () => {
    expect(check(opener, resume, tool, reply)).toBe(true);
    expect(check(opener, tool, reply, resume)).toBe(false);
    expect(check(opener, resume, opener, tool, reply)).toBe(false);
    expect(check(opener, resume, user('a fresh instruction'), tool, reply)).toBe(false);
    expect(check(opener, resume, reply, tool)).toBe(false);
    expect(check(opener, resume, assistant({ type: 'text', text: 'mcp__coordinator__status_read' }), reply)).toBe(false);
  });

  // The kill can land after the model sent the call and before its result was recorded: claude closes the
  // call itself when resumed, and the agent may then answer without calling again (rl-p6-a8 F1).
  const call = (id: string) => assistant({ type: 'tool_use', id, name: 'mcp__coordinator__status_read' });
  const result = (id: string, content: string) => ({
    type: 'user',
    message: { content: [{ type: 'tool_result', tool_use_id: id, content }] },
  });
  const cutOff =
    "[Tool call interrupted: the session ended before this call's result was recorded, so its outcome is unknown. Check whether it took effect before relying on it or running it again.]";
  const none = assistant({ type: 'text', text: 'No response requested.' });

  it('takes a call made again after the resume input', () => {
    expect(check(opener, call('a'), result('a', cutOff), none, resume, call('b'), result('b', 'quiet'), reply)).toBe(true);
  });

  it('takes the reply alone when the call was left unfinished before the resume input', () => {
    expect(check(opener, call('a'), result('a', cutOff), none, resume, reply)).toBe(true);
    expect(check(opener, call('a'), resume, reply)).toBe(true);
    expect(check(opener, call('a'), result('a', cutOff), none, resume)).toBe(false);
  });

  it('fails when the call finished before the resume input, or there was none, and none follows', () => {
    expect(check(opener, call('a'), result('a', 'quiet'), resume, reply)).toBe(false);
    expect(check(opener, resume, reply)).toBe(false);
  });
});

interface Run {
  agent: AgentId;
  /** The ids of the five inputs, in the order sent: status, sleep, mid-turn, interrupted, after. */
  sent: string[];
  turns: TurnRecord[];
  inputs: InputRecord[];
  /** The MCP requests that carried this session's credential (mcp.jsonl, filtered by session). */
  mcp: McpRecord[];
}

const own = (rpc: string[] | undefined): McpRecord => ({
  session: 'as_session',
  credential: 'ok',
  ...(rpc ? { rpc } : {}),
});

const CLAUDE: Run = {
  agent: 'claude',
  sent: ['in-2', 'in-7', 'in-10', 'in-13', 'in-16'],
  turns: [
    { turn: 1, inputs: ['in-2'], unattributed: [] },
    { turn: 2, inputs: ['in-7', 'in-10'], unattributed: [] },
    { turn: 3, inputs: ['in-13'], unattributed: [] },
    { turn: 4, inputs: ['in-16'], unattributed: [] },
  ],
  inputs: [
    { inputId: 'in-2', turn: 1, unattributed: false },
    { inputId: 'in-7', turn: 2, unattributed: false },
    { inputId: 'in-10', turn: 2, unattributed: false },
    { inputId: 'in-13', turn: 3, unattributed: false },
    { inputId: 'in-16', turn: 4, unattributed: false },
  ],
  mcp: [
    own(['server/discover']),
    own(['initialize']),
    own(['notifications/initialized']),
    own(undefined),
    own(['tools/list']),
    own(['tools/call:status_read']),
    own(['tools/call:sleep']),
    own(['notifications/cancelled']),
    own(['tools/call:sleep']),
  ],
};

// Codex 0.178.0, 2026-12-17: both the original and steered input echoed clientId in turn 2.
const CODEX: Run = {
  agent: 'codex',
  sent: ['in-2', 'in-7', 'in-10', 'in-13', 'in-16'],
  turns: [
    { turn: 1, inputs: ['in-2'], unattributed: [] },
    { turn: 2, inputs: ['in-7', 'in-10'], unattributed: [] },
    { turn: 3, inputs: ['in-13'], unattributed: [] },
    { turn: 4, inputs: ['in-16'], unattributed: [] },
  ],
  inputs: [
    { inputId: 'in-2', turn: 1, unattributed: false },
    { inputId: 'in-7', turn: 2, unattributed: false },
    { inputId: 'in-10', turn: 2, unattributed: false },
    { inputId: 'in-13', turn: 3, unattributed: false },
    { inputId: 'in-16', turn: 4, unattributed: false },
  ],
  mcp: [
    own(['initialize']),
    own(['notifications/initialized']),
    own(['tools/list']),
    own(['tools/call:status_read']),
    own(['tools/call:sleep']),
    own(['tools/call:sleep']),
    own(['notifications/cancelled']),
  ],
};

const attribution = (run: Run) => attributionProblems(run.agent, run.sent, run.turns, run.inputs);
/** The turns as the check compares them: the order of ids inside a list does not count. */
const sameTurns = (a: readonly TurnRecord[], b: readonly TurnRecord[]) => {
  const key = (turns: readonly TurnRecord[]) =>
    JSON.stringify(turns.map((turn) => [turn.turn, [...turn.inputs].sort(), [...turn.unattributed].sort()]));
  return key(a) === key(b);
};

it('agy puts the mid-turn input into the running turn, as claude does', () => {
  expect(attribution({ ...CLAUDE, agent: 'agy' })).toEqual([]);
  expect(attribution({ ...CODEX, agent: 'agy' })).toEqual([]);
});

const broken = (run: Run, change: (copy: Run) => void): Run => {
  const copy = structuredClone(run);
  change(copy);
  return copy;
};

describe.each([CLAUDE, CODEX])('the checks on a $agent run', (run) => {
  const [, sleep, midTurn] = run.sent as [string, string, string];

  it('as recorded: both pass', () => {
    expect(attribution(run)).toEqual([]);
    expect(mcpProblems(run.mcp)).toEqual([]);
  });

  it('rejects the old ambiguous attribution even when both input records agree with it', () => {
    const ambiguous = broken(run, (copy) => {
      copy.turns[1]!.inputs = [];
      copy.turns[1]!.unattributed = [sleep, midTurn];
      for (const input of copy.inputs.filter((i) => i.turn === 2)) {
        input.turn = null;
        input.unattributed = true;
      }
    });
    expect(attribution(ambiguous)).toContainEqual(expect.stringMatching(/^turn 2 took /));
  });

  it('turn 2 moves its first input between taken and unattributed (the review’s R18): fails', () => {
    const moved = broken(run, (copy) => {
      const turn2 = copy.turns[1]!;
      if (turn2.inputs.includes(sleep)) {
        turn2.inputs = turn2.inputs.filter((input) => input !== sleep);
        turn2.unattributed.push(sleep);
      } else {
        turn2.unattributed = turn2.unattributed.filter((input) => input !== sleep);
        turn2.inputs.push(sleep);
      }
    });
    expect(attribution(moved)).toContainEqual(expect.stringMatching(/^turn 2 took /));
  });

  it('the mid-turn input’s own record names the next turn: fails', () => {
    const elsewhere = broken(run, (copy) => {
      const record = copy.inputs.find((input) => input.inputId === midTurn)!;
      record.turn = (record.turn ?? 0) + 1;
      record.unattributed = false;
    });
    expect(attribution(elsewhere)).toEqual([expect.stringMatching(new RegExp(`^input ${midTurn}: its record says`))]);
  });

  it('any one input put in any other place of the turns: fails', () => {
    for (const id of run.sent)
      for (const [index] of run.turns.entries())
        for (const list of ['inputs', 'unattributed'] as const) {
          const moved = broken(run, (copy) => {
            for (const turn of copy.turns) {
              turn.inputs = turn.inputs.filter((input) => input !== id);
              turn.unattributed = turn.unattributed.filter((input) => input !== id);
            }
            copy.turns[index]![list].push(id);
          });
          if (sameTurns(moved.turns, run.turns)) continue;
          expect(attribution(moved), `input ${id} in turn ${index + 1}'s ${list}`).not.toEqual([]);
        }
  });

  it('any one input’s record naming another turn, or none: fails', () => {
    for (const [at, record] of run.inputs.entries())
      for (const turn of [null, 1, 2, 3, 4])
        for (const unattributed of [false, true]) {
          if (turn === record.turn && unattributed === record.unattributed) continue;
          const changed = broken(run, (copy) => {
            copy.inputs[at] = { inputId: record.inputId, turn, unattributed };
          });
          expect(attribution(changed), `input ${record.inputId} as ${JSON.stringify({ turn, unattributed })}`).not.toEqual(
            [],
          );
        }
  });

  it('an input missing, or a turn missing: fails', () => {
    expect(attribution({ ...run, sent: run.sent.slice(0, 4) })).not.toEqual([]);
    expect(attribution({ ...run, inputs: run.inputs.slice(1) })).not.toEqual([]);
    expect(attribution({ ...run, turns: run.turns.slice(0, 3) })).not.toEqual([]);
  });

  it('no MCP request of this session (R17): fails', () => {
    expect(mcpProblems([])).toEqual(['no MCP request carried the session’s credential']);
  });

  it('status_read not called, or sleep called once: fails', () => {
    const without = (call: string, times: number) => {
      let left = times;
      return run.mcp.filter((record) => !(record.rpc?.includes(call) && left-- > 0));
    };
    expect(mcpProblems(without('tools/call:status_read', 1))).toEqual(['status_read was not called']);
    expect(mcpProblems(without('tools/call:sleep', 1))).toEqual(['sleep was called 1 times, expected 2']);
    expect(mcpProblems([...run.mcp, own(['tools/call:sleep'])])).toEqual(['sleep was called 3 times, expected 2']);
  });
});
