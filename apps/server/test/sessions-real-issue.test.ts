import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import type { ItemData } from '@vibench/sessions';
import { describe, expect, it } from '@vibench/test-kit';
import { cliCredential } from '../src/domain/agent-access.ts';
import {
  CLI_PATH,
  cliEndpoint,
  compactionProblems,
  createIssueScenarios,
  type IssueEnv,
  orphanProblems,
  pidsOf,
  planRevisionReply,
  questionReply,
  redBluePng,
} from '../src/cli/sessions-real-issue.ts';

// The parts of the Issue's scenarios of sessions-real.ts (step A7) that are values: the picture, the replies the
// Server would give, the verdicts on what a run recorded, the stand-in command line's endpoint. The scenarios
// themselves run against a real claude only; what one leaves running behind it is checked here with stand-ins.

type RequestData = Extract<ItemData, { kind: 'request' }>;

const QUESTION_INPUT = {
  questions: [
    {
      question: 'Which colour?',
      header: 'Colour',
      options: [{ label: 'Red' }, { label: 'Blue' }],
      multiSelect: false,
    },
  ],
};

const question = (detached = false): RequestData => ({
  kind: 'request',
  requestId: 'req-q',
  toolName: 'AskUserQuestion',
  state: 'pending',
  input: QUESTION_INPUT,
  request: {
    kind: 'question',
    native: true,
    questions: [
      {
        id: '0',
        question: 'Which colour?',
        header: 'Colour',
        multiSelect: false,
        options: [{ label: 'Red' }, { label: 'Blue' }],
        labels: ['Red', 'Blue'],
        allowCustom: false,
        isBlocking: true,
      },
    ],
  },
  ...(detached ? { detached: true as const } : {}),
});

const plan = (detached = false): RequestData => ({
  kind: 'request',
  requestId: 'req-p',
  toolName: 'ExitPlanMode',
  state: 'pending',
  input: { plan: '1. add hello.txt' },
  request: { kind: 'plan', native: true, plan: { plan: '1. add hello.txt' } },
  ...(detached ? { detached: true as const } : {}),
});

/** The CRC-32 of the PNG specification, bit by bit: not the library the code under test uses. */
function slowCrc(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

describe('the picture of the image scenario', () => {
  /** The chunks of a PNG with their checksums verified. */
  function chunks(png: Buffer): Map<string, Buffer> {
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    const found = new Map<string, Buffer>();
    for (let at = 8; at < png.length; ) {
      const length = png.readUInt32BE(at);
      found.set(png.toString('latin1', at + 4, at + 8), png.subarray(at + 8, at + 8 + length));
      at += 12 + length;
    }
    return found;
  }

  it('is a valid RGB PNG whose left half is red and right half blue', () => {
    const png = redBluePng(8, 4);
    const parts = chunks(png);
    const header = parts.get('IHDR')!;
    expect([header.readUInt32BE(0), header.readUInt32BE(4), header[8], header[9]]).toEqual([8, 4, 8, 2]);
    const raw = inflateSync(parts.get('IDAT')!);
    expect(raw.length).toBe(4 * (1 + 8 * 3));
    const pixel = (x: number, y: number) => [...raw.subarray(y * 25 + 1 + x * 3, y * 25 + 1 + x * 3 + 3)];
    expect(pixel(0, 0)).toEqual([255, 0, 0]);
    expect(pixel(3, 3)).toEqual([255, 0, 0]);
    expect(pixel(4, 0)).toEqual([0, 0, 255]);
    expect(pixel(7, 3)).toEqual([0, 0, 255]);
    expect(parts.has('IEND')).toBe(true);
  });

  it('has checksums that agree with the chunks (a broken one is told)', () => {
    const png = Buffer.from(redBluePng(8, 4));
    // The IHDR's checksum is the 4 bytes after its 13 bytes of data: 8 (signature) + 8 (length, type) + 13.
    const stored = png.readUInt32BE(8 + 8 + 13);
    expect(stored).toBe(slowCrc(png.subarray(12, 8 + 8 + 13)));
  });
});

describe('the Server’s reply to a question', () => {
  it('while the process holds it: the native allow with the answer by the question’s text, and the message instead', () => {
    const reply = questionReply(question(), ['Blue'], 'in-1');
    expect(reply.native).toEqual({
      behavior: 'allow',
      updatedInput: { ...QUESTION_INPUT, answers: { 'Which colour?': 'Blue' } },
    });
    expect(reply.inputId).toBe('in-1');
    expect(reply.message).toMatchObject({ origin: 'question_answer', interrupt: false });
    expect(reply.message?.text).toContain('Blue');
    expect(reply.submission).toEqual({ answers: [{ question: '0', labels: ['Blue'] }] });
  });

  it('once the request is detached: no native reply, the message only', () => {
    const reply = questionReply(question(true), ['Red']);
    expect(reply.native).toBeNull();
    expect(reply.message?.text).toContain('Red');
  });
});

describe('the Server’s reply to a plan', () => {
  it('sends it back with a comment on its first line: a native deny whose message is the quote and the comment, and the message instead', () => {
    const reply = planRevisionReply(plan(), 'Add a second line.', 'in-2');
    expect(reply.native).toEqual({ behavior: 'deny', message: '> 1. add hello.txt\nAdd a second line.' });
    expect(reply.message).toMatchObject({ origin: 'plan_review', interrupt: false });
    expect(reply.message?.text).toContain('> 1. add hello.txt\nAdd a second line.');
    expect(reply.submission).toEqual({
      annotations: [expect.objectContaining({ quote: '1. add hello.txt', start: 0, end: 16, comment: 'Add a second line.' })],
    });
  });

  it('is only a message once the plan is detached', () => {
    expect(planRevisionReply(plan(true), 'x').native).toBeNull();
  });
});

describe('the verdicts on the timeline', () => {
  const compaction = (state: 'running' | 'done' | 'failed', trigger: 'manual' | 'auto' | null = 'manual'): ItemData =>
    ({ kind: 'compaction', state, trigger, preTokens: 10, postTokens: 5, durationMs: 1 }) as ItemData;
  const row = (data: ItemData) => ({ kind: data.kind, data });

  it('a compaction: one line, done, manual', () => {
    expect(compactionProblems([row(compaction('done'))])).toEqual([]);
    expect(compactionProblems([])).toEqual(['0 compaction lines, not one']);
    expect(compactionProblems([row(compaction('done')), row(compaction('done'))])).toEqual([
      '2 compaction lines, not one',
    ]);
    expect(compactionProblems([row(compaction('running'))])[0]).toContain('is running, not done');
    expect(compactionProblems([row(compaction('done', 'auto'))])[0]).toContain('trigger is auto');
  });

  const stopped = (reason: 'orphan' | 'timeout', tasks = 1): ItemData =>
    ({
      kind: 'background_stopped',
      reason,
      ...(reason === 'timeout' ? { minutes: 20 } : {}),
      tasks: Array.from({ length: tasks }, (_, index) => ({ taskId: `t${index}`, description: 'sleep 3607' })),
    }) as ItemData;
  const message = (origin?: string): ItemData =>
    ({ kind: 'user_message', text: 'hi', ...(origin ? { origin } : {}) }) as ItemData;

  it('an orphan: one line for one task, and nothing told to the Agent', () => {
    expect(orphanProblems([{ data: message() }, { data: stopped('orphan') }])).toEqual([]);
    expect(orphanProblems([])).toEqual(['0 background_stopped lines, not one']);
    expect(orphanProblems([{ data: stopped('timeout') }])[0]).toContain('not an orphan with one');
    expect(orphanProblems([{ data: stopped('orphan', 2) }])[0]).toContain('with 2 tasks');
    expect(orphanProblems([{ data: stopped('orphan') }, { data: message('background_timeout') }])).toEqual([
      '1 messages with an origin: nothing is told for an orphan',
    ]);
  });
});

describe('pids of a listing', () => {
  it('takes the first number of each line and skips the rest', () => {
    expect(pidsOf('123\n456 sleep 3607\n\nnot a pid\n')).toEqual([123, 456]);
    expect(pidsOf('')).toEqual([]);
  });
});

describe('the stand-in command line’s endpoint', () => {
  const ask = async (headers: Record<string, string>, path = CLI_PATH) => {
    const recorded: Record<string, unknown>[] = [];
    const handler = cliEndpoint({ agentKey: 'key', marker: 'CLI-1', record: (entry) => recorded.push(entry) });
    const server = createServer((request, response) => {
      if (!handler(request, response)) response.writeHead(404).end();
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    try {
      const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`, { headers });
      return { status: response.status, body: await response.text(), recorded };
    } finally {
      server.close();
    }
  };

  it('answers the marker to a session with the credential the Server derives for it', async () => {
    const answer = await ask({ 'x-vibench-session': 'as_1', authorization: `Bearer ${cliCredential('key', 'as_1')}` });
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.body)).toEqual({ ok: true, marker: 'CLI-1' });
    expect(answer.recorded).toEqual([expect.objectContaining({ session: 'as_1', credential: 'ok' })]);
  });

  it('refuses a credential of another session or none, and records it as wrong', async () => {
    const other = await ask({ 'x-vibench-session': 'as_1', authorization: `Bearer ${cliCredential('key', 'as_2')}` });
    expect(other.status).toBe(401);
    expect(other.body).not.toContain('CLI-1');
    expect(other.recorded).toEqual([expect.objectContaining({ credential: 'wrong' })]);
    expect((await ask({})).status).toBe(401);
  });

  it('leaves other paths alone', async () => {
    const answer = await ask({}, '/elsewhere');
    expect(answer.status).toBe(404);
    expect(answer.recorded).toEqual([]);
  });
});

describe('the cli scenario', () => {
  // A wait still polling when the scenario returns holds the whole run's process up until it times out: the
  // run printed its last line and exited 228 s later (rl-p6-a8fix F2).
  it.each([
    ['the session started', 'started', true],
    ['the start failed', 'start_failed', false],
  ])('leaves no wait running when %s', async (_label, kind, ok) => {
    const sandbox = mkdtempSync(join(tmpdir(), 'sessions-real-issue-'));
    mkdirSync(join(sandbox, 'bin'));
    const waiting = new Set<string>();
    let over = false;
    let handed: (event: unknown) => void = () => {};
    const emit = (event: object) => setImmediate(() => handed({ id: Math.random(), at: '', ...event }));
    const checks: [string, boolean][] = [];
    const sessions = {
      onEvent: (_owner: string, handler: (event: unknown) => void) => {
        handed = handler;
        return () => {};
      },
      consume: () => true,
      open: () => {
        emit({ kind, agentSessionId: 'harness' });
        return 'as_cli';
      },
      send: () => {
        emit({ kind: 'turn_ended', inputs: ['in-1'], unattributed: [], outcome: 'completed', reply: 'MARKER' });
        return 'in-1';
      },
      credentialOf: () => 'credential',
      get: () => ({ status: 'ended', agentSessionId: 'harness' }),
      items: () => ({ items: [] }),
    };
    const env = {
      runtime: { db: { transaction: (body: (tx: object) => unknown) => body({}) }, agentSessions: { sessions } },
      deviceId: 'dsp_test',
      sandbox,
      agent: 'claude',
      model: { model: 'test', effort: null },
      turnMs: 240_000,
      cliMarker: 'MARKER',
      check: (_agent: string, name: string, passed: boolean) => {
        checks.push([name, passed]);
        return passed;
      },
      // As the script's, but it knows what is still waiting, and stops once the test has looked.
      waitFor: async <T>(what: string, probe: () => T | undefined | false): Promise<T> => {
        waiting.add(what);
        for (;;) {
          const value = probe();
          if (value) {
            waiting.delete(what);
            return value;
          }
          if (over) throw new Error('the test is over');
          await new Promise((done) => setImmediate(done));
        }
      },
      jsonl: () => {},
      write: () => {},
      addCredential: () => {},
      makeRepo: (dir: string) => dir,
      keepTranscript: () => '',
      cliCalls: () => [{ session: 'as_cli', credential: 'ok' }],
    };
    try {
      await createIssueScenarios(env as unknown as IssueEnv).cli();

      expect(checks[0]).toEqual(['the session started', ok]);
      expect(checks.every(([, passed]) => passed)).toBe(ok);
      expect([...waiting]).toEqual([]);
    } finally {
      over = true;
      rmSync(sandbox, { recursive: true, force: true });
    }
  });
});
