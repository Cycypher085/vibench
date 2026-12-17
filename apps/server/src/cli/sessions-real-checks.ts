// The checks of sessions-real.ts that read what a run recorded. Pure, so that a saved record can be checked
// again, and a record broken on purpose shown to fail them (review R17, R18).
import type { AgentId } from '@vibench/protocol';

/** How claude closes, when resumed, a call whose result its lost process never recorded. */
const CUT_OFF = '[Tool call interrupted';

/**
 * Claude's own JSONL, in order. Tool results are user messages too, but are not inputs. The work asked for is
 * a status_read and the reply. After the resume input the reply must come, and with it either a call made
 * then, or one made before it and left unfinished: the kill can land after the model sent the call, and the
 * resumed agent may answer without calling again.
 */
export function resumedClaudeWork(record: string, opener: string, resume: string, expectedReply: string): boolean {
  const inputs: string[] = [];
  const unfinished = new Set<string>();
  let called = false;
  let replied = false;
  for (const line of record.split('\n').filter(Boolean)) {
    const entry = JSON.parse(line) as {
      type?: string;
      message?: {
        content?: string | { type: string; id?: string; tool_use_id?: string; name?: string; text?: string; content?: unknown }[];
      };
    };
    const content = entry.message?.content;
    if (entry.type === 'user') {
      if (typeof content === 'string') inputs.push(content);
      else if (Array.isArray(content)) {
        const text = content.filter((block) => block.type === 'text').map((block) => block.text).join('');
        if (text) inputs.push(text);
        for (const block of content) {
          const cutOff = typeof block.content === 'string' && block.content.startsWith(CUT_OFF);
          if (block.type === 'tool_result' && !cutOff) unfinished.delete(block.tool_use_id ?? '');
        }
      }
    }
    if (entry.type !== 'assistant' || !Array.isArray(content)) continue;
    for (const block of content) {
      if (block.type === 'tool_use' && block.name === 'mcp__coordinator__status_read') {
        if (inputs.length < 2) unfinished.add(block.id ?? '');
        else called = true;
      }
      const done = inputs.length === 2 && (called || unfinished.size > 0);
      if (done && block.type === 'text' && block.text?.trim() === expectedReply) replied = true;
    }
  }
  return inputs.length === 2 && inputs[0] === opener && inputs[1] === resume && replied;
}

export interface TurnRecord {
  turn: number;
  inputs: string[];
  unattributed: string[];
}

/** An input as the package keeps it (Sessions.input). */
export interface InputRecord {
  inputId: string;
  turn: number | null;
  unattributed: boolean;
}

/** A line of mcp.jsonl: one HTTP request to the MCP server. */
export interface McpRecord {
  session?: string;
  credential?: string;
  rpc?: string[];
}

const sorted = (ids: readonly string[]) => [...ids].sort();

/**
 * What each turn took, by the ids the script sent: the status input, the sleep, the mid-turn input, the
 * interrupted one, the one after. All three agents put the mid-turn input into the running turn.
 * Each input's own record names the turn
 * that took it, or none when it is listed as unattributed. Returns what does not hold; empty when all does.
 */
export function attributionProblems(
  _agent: AgentId,
  sent: readonly string[],
  turns: readonly TurnRecord[],
  inputs: readonly InputRecord[],
): string[] {
  if (sent.length !== 5) return [`${sent.length} inputs sent, expected 5`];
  const [status, sleep, midTurn, interrupted, after] = sent as [string, string, string, string, string];
  const expected = [
    [[status], []],
    [[sleep, midTurn], []],
    [[interrupted], []],
    [[after], []],
  ];
  const problems: string[] = [];
  if (turns.length !== expected.length) problems.push(`${turns.length} turns, expected ${expected.length}`);
  expected.forEach(([inputs, unattributed], index) => {
    const turn = turns[index];
    if (!turn) return;
    const got = JSON.stringify({ inputs: sorted(turn.inputs), unattributed: sorted(turn.unattributed) });
    const want = JSON.stringify({ inputs: sorted(inputs!), unattributed: sorted(unattributed!) });
    if (got !== want) problems.push(`turn ${turn.turn} took ${got}, expected ${want}`);
  });
  for (const id of sent) {
    const record = inputs.find((input) => input.inputId === id);
    const taken = turns.find((turn) => turn.inputs.includes(id));
    const listed = turns.some((turn) => turn.unattributed.includes(id));
    const want = taken ? { turn: taken.turn, unattributed: false } : { turn: null, unattributed: listed };
    if (!record) problems.push(`input ${id} has no record`);
    else if (record.turn !== want.turn || record.unattributed !== want.unattributed)
      problems.push(
        `input ${id}: its record says ${JSON.stringify({ turn: record.turn, unattributed: record.unattributed })}, the turns say ${JSON.stringify(want)}`,
      );
  }
  return problems;
}

/**
 * The agent reached the MCP server with its session's credential and called what the prompts ask for:
 * status_read, then sleep twice. What shows that codex connected: its start reports no MCP servers (review R17).
 */
export function mcpProblems(own: readonly McpRecord[]): string[] {
  if (!own.length) return ['no MCP request carried the session’s credential'];
  const calls = own.flatMap((record) => record.rpc ?? []);
  const problems: string[] = [];
  if (!calls.includes('tools/call:status_read')) problems.push('status_read was not called');
  const sleeps = calls.filter((call) => call === 'tools/call:sleep').length;
  if (sleeps !== 2) problems.push(`sleep was called ${sleeps} times, expected 2`);
  return problems;
}
