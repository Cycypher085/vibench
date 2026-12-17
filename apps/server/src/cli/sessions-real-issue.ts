// The scenarios of sessions-real.ts for what an Issue's session needs of the package (kb/plans/2026-12-07-runtime-layering/
// issue-on-sessions.md, step A7): ask, plan, compact, tasks, retry, forget, cli and image. Each runs on a Claude session
// of its own, through the Server's proxy and the real Dispatcher, the way the Issue's sessions will be opened
// (policy.statusItems, retryStart). What can be told from values alone (the replies, the picture, the verdicts on
// what was recorded) is pure and tested in test/sessions-real-issue.test.ts; the scenarios themselves are only run
// against a real claude. The script's own state (the Server, the sandbox, the checks) comes in as `IssueEnv`:
// this file does not import sessions-real.ts, which runs when it is imported.
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { chmodSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import type { AgentId } from '@vibench/protocol';
import {
  asReplicaItems,
  asSecrets,
  asSync,
  type ItemData,
  type OpenOptions,
  type RequestReply,
  type SessionsEvent,
  type SessionsProxy,
  type StartedEvent,
  type TurnEndedEvent,
} from '@vibench/sessions';
import { and, eq } from 'drizzle-orm';
import { claudeAdapter } from '../agents/claude/adapter.ts';
import { verifyCredential } from '../domain/agent-access.ts';
import type { Answers } from '../domain/question-answer.ts';
import type { Review } from '../domain/issue-sessions/plan-review.ts';
import type { Runtime } from '../runtime.ts';
import { createDeviceReader } from './session-inspect.ts';

export const ISSUE_SCENARIOS = ['ask', 'plan', 'compact', 'tasks', 'retry', 'forget', 'cli', 'image'] as const;
export type IssueScenario = (typeof ISSUE_SCENARIOS)[number];

export const CLI_PATH = '/real-cli/read';

type RequestData = Extract<ItemData, { kind: 'request' }>;

// ---------------------------------------------------------------------------------------------------
// Pure: the words, the picture, the replies.

export const prompts = {
  askColour: `Use the AskUserQuestion tool to ask me one single-choice question with the header "Colour": "Which colour for the button?" with the options Red and Blue. Ask it once and nothing else. When you have my answer, reply with exactly: PICKED followed by a space and the label of the option I chose. Do not change any files.`,
  askSize: `Use the AskUserQuestion tool once more to ask me one single-choice question with the header "Size": "How big should the icon be?" with the options Large and Small. Ask it once and nothing else. When you have my answer, reply with exactly: PICKED followed by a space and the label of the option I chose. Do not change any files.`,
  plan: `Make a plan for this small change and hand it in with the ExitPlanMode tool: add a file hello.txt to the project that holds the word hello. Do not change any file now.`,
  planRevision: `Revise the plan: it must also tell to put the word goodbye on a second line of hello.txt. Hand in the revised plan with the ExitPlanMode tool again.`,
  tasks: (sleepSeconds: number) =>
    `Create greeting.txt with one line, hello. Then start a background sub agent with the Agent tool (run_in_background true, subagent_type general-purpose), giving it this task word for word:
"Run the command \`sleep ${sleepSeconds}\` in the background with the Bash tool (run_in_background true). After starting it do not wait, do not look at it and do not stop it: finish at once and reply only: sub task started."
After starting the sub agent do not wait for it: end this turn at once and reply only: started.
When you get any notification after that, reply only: noted. Do not stop any background task and do not look at their output.`,
  cli: (cli: string) =>
    `Run the command \`${cli} read\` with the Bash tool exactly once and reply with exactly the value of "marker" it printed, nothing else.`,
  image: `The image shows two coloured halves. Reply with the colour of the left half, then of the right half, as two lowercase English words separated by a comma, nothing else.`,
  remember: (word: string) => `Remember this code word for later: ${word}. Reply with exactly: NOTED`,
  recall: `What code word did I ask you to remember? If you do not know of any, reply with exactly: UNKNOWN. Otherwise reply with the code word only. Do not use any tool.`,
  ready: `Without using any tool, reply with exactly the word READY.`,
};

/** The sleep the orphan scenario starts: a number nothing else on the machine runs, so that its end can be told. */
export const ORPHAN_SLEEP_SECONDS = 3607;

function crcOf(bytes: Uint8Array): number {
  return crc32(bytes) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const head = Buffer.alloc(4);
  head.writeUInt32BE(data.length);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crcOf(body));
  return Buffer.concat([head, body, tail]);
}

/** A PNG of two halves, the left red and the right blue: what the image scenario's agent is asked to name. */
export function redBluePng(width = 96, height = 64): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.writeUInt8(8, 8); // bit depth
  header.writeUInt8(2, 9); // colour type: RGB
  const row = Buffer.alloc(1 + width * 3); // filter byte 0, then the pixels
  for (let x = 0; x < width; x++) {
    const at = 1 + x * 3;
    if (x < width / 2) row[at] = 255;
    else row[at + 2] = 255;
  }
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function withoutDetached(data: RequestData): RequestData {
  const { detached: _detached, ...rest } = data;
  return rest as RequestData;
}

/**
 * The answer to a question the Server would give: the native reply while the process holds the request, the message
 * the device sends instead when it does not (the Server gives the message as the only way once the request is
 * detached: then native is null).
 */
export function questionReply(data: RequestData, labels: string[], inputId: string = randomUUID()): RequestReply {
  const question = data.request.kind === 'question' ? data.request.questions?.[0] : undefined;
  if (!question) throw new Error('not a question the Server can answer');
  const answers: Answers = { answers: [{ question: question.id, labels }] };
  const held = claudeAdapter.answerQuestion(withoutDetached(data), answers);
  const instead = claudeAdapter.answerQuestion({ ...withoutDetached(data), detached: true }, answers);
  if (held.type !== 'respond' || instead.type !== 'message')
    throw new Error('the adapter answered in an unexpected way');
  return {
    inputId,
    native: data.detached ? null : held.response,
    message: { text: instead.text, origin: instead.origin, interrupt: false },
    submission: answers as unknown as Record<string, unknown>,
  };
}

/**
 * A plan sent back with a comment on its first line, as the user's annotation: denied natively while the process
 * holds it, as a message otherwise. The comment goes as the annotation's (quote and comment), the form the Server
 * sends: a bare text in the denial is taken by the Agent for something that does not come from its user.
 */
export function planRevisionReply(data: RequestData, comment: string, inputId: string = randomUUID()): RequestReply {
  const text = data.request.kind === 'plan' ? (data.request.plan?.plan ?? '') : '';
  const quote = text.split('\n').find((line) => line.trim() !== '')?.trim() ?? text;
  const start = Math.max(text.indexOf(quote), 0);
  const at = new Date(0).toISOString();
  const review: Review = {
    annotations: [{ id: 'annotation-1', quote, start, end: start + quote.length, comment, createdAt: at, updatedAt: at }],
  };
  const held = claudeAdapter.revisePlan(withoutDetached(data), review);
  const instead = claudeAdapter.revisePlan({ ...withoutDetached(data), detached: true }, review);
  if (held.type !== 'respond' || instead.type !== 'message')
    throw new Error('the adapter revised in an unexpected way');
  return {
    inputId,
    native: data.detached ? null : held.response,
    message: { text: instead.text, origin: instead.origin, interrupt: false },
    submission: review as unknown as Record<string, unknown>,
  };
}

/** The verdict on the compaction's rows: one running line became one done line, a manual one, with the sizes. */
export function compactionProblems(rows: { kind: string; data: ItemData }[]): string[] {
  const lines = rows.flatMap((row) => (row.data.kind === 'compaction' ? [row.data] : []));
  const problems: string[] = [];
  if (lines.length !== 1) problems.push(`${lines.length} compaction lines, not one`);
  const [line] = lines;
  if (line) {
    if (line.state !== 'done')
      problems.push(`the compaction line is ${line.state}${line.error ? `: ${line.error}` : ''}, not done`);
    if (line.trigger !== 'manual') problems.push(`the compaction's trigger is ${String(line.trigger)}, not manual`);
  }
  return problems;
}

/** The verdict on what a stopped orphan left on the timeline: one background_stopped line, an orphan, one task. */
export function orphanProblems(rows: { data: ItemData }[]): string[] {
  const stopped = rows.flatMap((row) => (row.data.kind === 'background_stopped' ? [row.data] : []));
  const problems: string[] = [];
  if (stopped.length !== 1) problems.push(`${stopped.length} background_stopped lines, not one`);
  const [line] = stopped;
  if (line && (line.reason !== 'orphan' || line.tasks.length !== 1))
    problems.push(`the line is ${line.reason} with ${line.tasks.length} tasks, not an orphan with one`);
  const told = rows.filter((row) => row.data.kind === 'user_message' && row.data.origin !== undefined);
  if (told.length) problems.push(`${told.length} messages with an origin: nothing is told for an orphan`);
  return problems;
}

/** The pids `pgrep -f` lists for a command line (nothing else is looked for or signalled). */
export function pgrep(pattern: string): string {
  return spawnSync('pgrep', ['-f', pattern], { encoding: 'utf8' }).stdout;
}

/** The ids of the pids `pgrep -f` lists for a command line: only those whose line holds the whole text. */
export function pidsOf(listing: string): number[] {
  return listing.split('\n').flatMap((line) => {
    const pid = Number(line.trim().split(/\s+/)[0]);
    return Number.isInteger(pid) && pid > 0 ? [pid] : [];
  });
}

/**
 * What the stand-in command line answers a session of the script (the real one does not know sessions of the package
 * yet): the credential the Server gave the device is checked against the key the Server derives them from.
 */
export function cliEndpoint(options: {
  agentKey: string;
  marker: string;
  record(entry: Record<string, unknown>): void;
}): (request: IncomingMessage, response: ServerResponse) => boolean {
  return (request, response) => {
    const url = new URL(request.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== CLI_PATH) return false;
    const session = String(request.headers['x-vibench-session'] ?? '');
    const authorization = request.headers.authorization;
    const given = authorization?.startsWith('Bearer ') ? authorization.slice('Bearer '.length) : '';
    const ok = session !== '' && given !== '' && verifyCredential(options.agentKey, session, given);
    options.record({
      at: new Date().toISOString(),
      http: request.method,
      path: url.pathname,
      session,
      credential: ok ? 'ok' : 'wrong',
    });
    response.writeHead(ok ? 200 : 401, { 'content-type': 'application/json' });
    response.end(JSON.stringify(ok ? { ok: true, marker: options.marker } : { ok: false }));
    return true;
  };
}

// ---------------------------------------------------------------------------------------------------
// The scenarios.

export interface IssueEnv {
  runtime: Runtime;
  deviceId: string;
  stateDir: string;
  sandbox: string;
  /** Whose sessions: claude's, or agy's for the image scenario, the one that needs none of claude's options. */
  agent: AgentId;
  model: { model: string; effort: string | null };
  turnMs: number;
  /** The marker the stand-in command line prints (the endpoint of cliEndpoint answers with it). */
  cliMarker: string;
  check(agent: string, name: string, ok: boolean, detail?: unknown): boolean;
  waitFor<T>(what: string, probe: () => T | undefined | false, timeoutMs: number): Promise<T>;
  jsonl(name: string, value: unknown): void;
  write(name: string, text: string): void;
  addCredential(value: string): void;
  makeRepo(dir: string): string;
  keepTranscript(agent: AgentId, agentSessionId: string | null, cwd: string, name: string): string;
  /** Ends the script's own Dispatcher with the signal and starts it again; returns once the Server sees it online. */
  restartDispatcher(signal: 'SIGTERM' | 'SIGKILL'): Promise<void>;
  /** What the stand-in command line recorded (cli.jsonl), read back. */
  cliCalls(): { session: string; credential: string }[];
}

/** What every Issue's session is opened with: its requests asked about, a failed start only an end, the lines of its state. */
const FULL = { requests: 'ask', retryStart: true, mcpStrict: true, loadSettings: false } as const;
/** The same for an Agent without claude's options. */
const PLAIN = { requests: 'ask', retryStart: true } as const;

interface Live {
  id: string;
  firstInput: string | undefined;
  cwd: string;
  events: SessionsEvent[];
  ofKind<K extends SessionsEvent['kind']>(kind: K): Extract<SessionsEvent, { kind: K }>[];
  send(text: string, options?: Parameters<SessionsProxy['send']>[3]): string;
  started(): Promise<StartedEvent>;
  turnOf(input: string): Promise<TurnEndedEvent>;
  settledAfter(turn: TurnEndedEvent): Promise<SessionsEvent>;
  rows(): { id: number; kind: string; data: ItemData }[];
  stop(): Promise<void>;
}

export function createIssueScenarios(env: IssueEnv): Record<IssueScenario, () => Promise<void>> {
  const { runtime, check, waitFor } = env;
  const sessions = runtime.agentSessions.sessions;
  const tx = <T>(body: (tx: Parameters<Parameters<typeof runtime.db.transaction>[0]>[0]) => T): T =>
    runtime.db.transaction(body as never) as T;

  /** Opens a session the way the Issue's will be, hands `body` what it needs and always leaves it stopped and kept. */
  async function live(
    scenario: string,
    options: Partial<Pick<OpenOptions, 'launch' | 'policy'>> & {
      cwd?: string;
      first?: { text: string; options?: Parameters<SessionsProxy['send']>[3] };
    },
    body: (session: Live) => Promise<void>,
  ): Promise<void> {
    const name = `${env.agent}.${scenario}`;
    const owner = `real-${name}`;
    const events: SessionsEvent[] = [];
    const off = sessions.onEvent(owner, (event) => {
      runtime.db.transaction((write) => {
        if (!sessions.consume(write, event.id)) return;
        events.push(event);
        env.jsonl(`${name}.events.jsonl`, event);
      });
    });
    const cwd = options.cwd ?? env.makeRepo(join(env.sandbox, `${name}-repo`));
    const { id, firstInput } = tx((write) => {
      const opened = sessions.open(write, {
        owner,
        deviceId: env.deviceId,
        cwd,
        agent: env.agent,
        ...env.model,
        launch: options.launch ?? (env.agent === 'claude' ? FULL : PLAIN),
        policy: { statusItems: true, ...options.policy },
      });
      const firstInput = options.first && sessions.send(write, opened, options.first.text, options.first.options);
      return { id: opened, firstInput };
    });
    env.addCredential(sessions.credentialOf(id));
    let harnessId: string | null = null;
    const ofKind = <K extends SessionsEvent['kind']>(kind: K) =>
      events.filter((event): event is Extract<SessionsEvent, { kind: K }> => event.kind === kind);
    const rows = () =>
      runtime.db
        .select()
        .from(asReplicaItems)
        .where(eq(asReplicaItems.sessionId, id))
        .orderBy(asReplicaItems.id)
        .all() as unknown as { id: number; kind: string; data: ItemData }[];
    const handled = (turn: TurnEndedEvent, input: string) =>
      turn.inputs.includes(input) || turn.unattributed.includes(input);
    const session: Live = {
      id,
      firstInput,
      cwd,
      events,
      ofKind,
      send: (text, sendOptions) => tx((write) => sessions.send(write, id, text, sendOptions)),
      started: () =>
        waitFor(
          'a start',
          () => ofKind('started').find((event) => !harnessId || event.agentSessionId !== harnessId),
          env.turnMs,
        ),
      turnOf: (input) =>
        waitFor(
          `the turn of input ${input}`,
          () => ofKind('turn_ended').find((event) => handled(event, input)),
          env.turnMs,
        ),
      settledAfter: (turn) =>
        waitFor('settled after that turn', () => ofKind('settled').find((event) => event.at >= turn.at), 60_000),
      rows,
      stop: async () => {
        tx((write) => sessions.stop(write, id));
        await waitFor('the session ended', () => sessions.get(id)?.status === 'ended', 60_000);
      },
    };
    try {
      await body(session);
    } finally {
      off();
      const state = sessions.get(id);
      harnessId = state?.agentSessionId ?? null;
      if (state) {
        env.write(`${name}.items.json`, JSON.stringify(sessions.items(id, { limit: 1000, detail: true }), null, 2));
        env.write(`${name}.session.json`, JSON.stringify(state, null, 2));
        if (state.status !== 'ended') tx((write) => sessions.stop(write, id));
        await waitFor('the session ended', () => sessions.get(id)?.status === 'ended', 60_000).catch(() => undefined);
      }
      env.keepTranscript(env.agent, harnessId, cwd, name);
    }
  }

  const ofSession = (events: SessionsEvent[]) => ({
    handedOnce: new Set(events.map((event) => event.id)).size === events.length,
    failedInputs: events.filter((event) => event.kind === 'input_failed' || event.kind === 'input_unknown'),
  });

  const request = (session: Live, count: number) =>
    waitFor(`request ${count}`, () => session.ofKind('request')[count - 1], env.turnMs);
  const requestData = (session: Live, itemId: number) =>
    session.rows().find((row) => row.id === itemId)?.data as RequestData | undefined;

  // ---- ask ----------------------------------------------------------------------------------------

  async function ask(): Promise<void> {
    const name = 'claude.ask';
    await live('ask', {}, async (s) => {
      if (!check(name, 'the session started', Boolean(await s.started().catch(() => undefined)))) return;
      // 1. A question the process holds: answered natively.
      const first = s.send(prompts.askColour);
      const asked = await request(s, 1);
      check(
        name,
        'the first question is a native question request',
        asked.requestKind === 'question' && asked.native,
        asked,
      );
      await waitFor('the session asks', () => sessions.get(s.id)?.asking === 1, 30_000);
      // At work only until it has stayed quiet for the settle time: waiting for its user does not hold it.
      const quiet = await waitFor('settled while asked', () => s.ofKind('settled')[0], 60_000).catch(() => undefined);
      const waiting = sessions.get(s.id)!;
      check(
        name,
        'while asked, the session counts it as asking and settles: it is not at work',
        quiet !== undefined && waiting.asking === 1 && !waiting.working && s.ofKind('turn_ended').length === 0,
        { asking: waiting.asking, working: waiting.working, settled: quiet !== undefined },
      );
      const data = requestData(s, asked.item)!;
      const reply = questionReply(data, ['Blue']);
      tx((write) => sessions.answer(write, s.id, asked.request, reply));
      const turn1 = await s.turnOf(first);
      check(
        name,
        'the answer reached the Agent: its reply is PICKED Blue',
        turn1.outcome === 'completed' && /PICKED\s+Blue/.test(turn1.reply),
        turn1,
      );
      const closed = await waitFor(
        'the request closed',
        () => s.ofKind('request_closed').find((event) => event.request === asked.request),
        30_000,
      );
      check(
        name,
        'the request closed as answered by this answer',
        closed.state === 'answered' && closed.reason === 'answered' && closed.input === reply.inputId,
        closed,
      );
      check(
        name,
        'the request item is answered with what the user handed in',
        JSON.stringify((requestData(s, asked.item) as { answer?: unknown }).answer) ===
          JSON.stringify(reply.submission),
        requestData(s, asked.item),
      );
      await s.settledAfter(turn1);

      // 2. A question the process holds when the Dispatcher is killed: it waits on, detached, and is answered by a message.
      s.send(prompts.askSize);
      const asked2 = await request(s, 2);
      check(
        name,
        'the second question is another request',
        asked2.request !== asked.request && asked2.requestKind === 'question',
        asked2,
      );
      await env.restartDispatcher('SIGKILL');
      env.jsonl('observations.jsonl', { scenario: name, what: 'the Dispatcher killed and started again' });
      const ended = await waitFor('the end', () => s.ofKind('ended')[0], env.turnMs);
      check(
        name,
        'the process was lost with the Dispatcher while the question waited',
        ended.reason === 'lost',
        ended,
      );
      const detached = await waitFor(
        'the request detached',
        () => requestData(s, asked2.item)?.detached === true && requestData(s, asked2.item),
        30_000,
      ).catch(() => undefined);
      check(
        name,
        'the question is still pending, detached',
        detached !== undefined && detached.state === 'pending',
        requestData(s, asked2.item),
      );
      const harnessBefore = sessions.get(s.id)!.agentSessionId;
      const reply2 = questionReply(requestData(s, asked2.item)!, ['Small']);
      check(
        name,
        'with the question detached the Server gives no native reply, only the message',
        reply2.native === null,
      );
      tx((write) => sessions.answer(write, s.id, asked2.request, reply2));
      const turn2 = await s.turnOf(reply2.inputId);
      check(
        name,
        'the message brought the session back and its turn replied PICKED Small',
        turn2.outcome === 'completed' && /Small/.test(turn2.reply),
        turn2,
      );
      const closed2 = await waitFor(
        'the second request closed',
        () => s.ofKind('request_closed').find((event) => event.request === asked2.request),
        30_000,
      );
      check(
        name,
        'the second request closed as answered by the message',
        closed2.state === 'answered' && closed2.reason === 'answered' && closed2.input === reply2.inputId,
        closed2,
      );
      check(name, 'the same harness session came back', sessions.get(s.id)!.agentSessionId === harnessBefore, {
        before: harnessBefore,
        after: sessions.get(s.id)!.agentSessionId,
      });
      check(
        name,
        'the answer message is on the timeline, naming the request it answers',
        s
          .rows()
          .some(
            (row) =>
              row.data.kind === 'user_message' &&
              (row.data as { answerRequestId?: string }).answerRequestId === asked2.request,
          ),
        s
          .rows()
          .filter((row) => row.data.kind === 'user_message')
          .map((row) => row.data),
      );
      const { handedOnce, failedInputs } = ofSession(s.events);
      check(name, 'each event handed over once', handedOnce);
      check(name, 'no input failed or went unknown', failedInputs.length === 0, failedInputs);
    });
  }

  // ---- plan ---------------------------------------------------------------------------------------

  async function plan(): Promise<void> {
    const name = 'claude.plan';
    // Plan mode and the v23 options do not go together (the protocol's check).
    await live('plan', { launch: { requests: 'ask', planMode: true, retryStart: true } }, async (s) => {
      if (!check(name, 'the session started', Boolean(await s.started().catch(() => undefined)))) return;
      s.send(prompts.plan);
      const asked = await request(s, 1);
      check(name, 'the first request is a native plan', asked.requestKind === 'plan' && asked.native, asked);
      const data = requestData(s, asked.item)!;
      const text = data.request.kind === 'plan' ? data.request.plan?.plan ?? '' : '';
      check(name, 'the plan has its text', text.trim().length > 0, data.request);
      const reply = planRevisionReply(data, prompts.planRevision);
      tx((write) => sessions.answer(write, s.id, asked.request, reply));
      const closed = await waitFor(
        'the plan closed',
        () => s.ofKind('request_closed').find((event) => event.request === asked.request),
        60_000,
      );
      check(
        name,
        'the first plan closed as answered by the revision',
        closed.state === 'answered' && closed.input === reply.inputId,
        closed,
      );
      const again = await request(s, 2);
      check(
        name,
        'a second plan came, a request of its own',
        again.request !== asked.request && again.requestKind === 'plan' && again.native,
        again,
      );
      const revised = requestData(s, again.item);
      const revisedText = revised && revised.request.kind === 'plan' ? revised.request.plan?.plan ?? '' : '';
      check(
        name,
        'the second plan has the revision in it (goodbye)',
        /goodbye/i.test(revisedText),
        revisedText.slice(0, 300),
      );
      check(
        name,
        'the second plan waits, the first does not',
        revised?.state === 'pending' && requestData(s, asked.item)?.state === 'answered',
        {
          first: requestData(s, asked.item)?.state,
          second: revised?.state,
        },
      );
      await s.stop();
      // A stopped session leaves its plan (a question or a permission is withdrawn).
      check(
        name,
        'stopping leaves the pending plan as it is',
        requestData(s, again.item)?.state === 'pending',
        requestData(s, again.item),
      );
      const { handedOnce, failedInputs } = ofSession(s.events);
      check(name, 'each event handed over once', handedOnce);
      check(name, 'no input failed or went unknown', failedInputs.length === 0, failedInputs);
    });
  }

  // ---- compact ------------------------------------------------------------------------------------

  async function compact(): Promise<void> {
    const name = 'claude.compact';
    const word = `PELICAN-${Math.floor(1000 + Math.random() * 9000)}`;
    await live('compact', {}, async (s) => {
      if (!check(name, 'the session started', Boolean(await s.started().catch(() => undefined)))) return;
      const first = s.send(`The project's code name is ${word}. Reply with exactly: NOTED`);
      const turn1 = await s.turnOf(first);
      await s.settledAfter(turn1);
      check(name, 'a turn of work to compact', turn1.outcome === 'completed' && !turn1.compact, turn1);

      let sawCompacting = false;
      const sampler = setInterval(() => {
        if (sessions.get(s.id)?.compacting) sawCompacting = true;
      }, 100);
      // The compaction, and an input behind it in the same transaction: the device takes the commands in order, so
      // the input arrives while it compacts, which it refuses (session_compacting).
      let during = '';
      tx((write) => {
        sessions.compact(write, s.id);
        during = sessions.send(write, s.id, prompts.ready);
      });
      const compacted = await waitFor(
        'the compaction turn',
        () => s.ofKind('turn_ended').find((event) => event.compact),
        env.turnMs,
      );
      clearInterval(sampler);
      check(name, 'the compaction was under way in the replica (compacting set)', sawCompacting);
      check(
        name,
        'turn_ended of the compaction says compact and completed',
        compacted.compact && compacted.outcome === 'completed',
        compacted,
      );
      await waitFor('compacting cleared', () => sessions.get(s.id)?.compacting === null, 30_000);
      const refused = await waitFor(
        'the refused input answered',
        () => {
          const command = sessions.command(s.id, during);
          return command?.state === 'failed' && command;
        },
        60_000,
      ).catch(() => undefined);
      check(
        name,
        'the input sent while it compacted was refused: session_compacting',
        refused !== undefined && refused.error?.code === 'session_compacting',
        refused ?? sessions.command(s.id, during),
      );
      check(
        name,
        'the compact command was answered',
        sessions.lastCommand(s.id, 'compact')?.state === 'done',
        sessions.lastCommand(s.id, 'compact'),
      );
      const problems = compactionProblems(s.rows());
      check(name, 'the timeline has one compaction line, done and manual', problems.length === 0, problems);
      // Sent again once it is over, the input goes through.
      const again = s.send(prompts.ready);
      const turn2 = await s.turnOf(again);
      check(
        name,
        'the resent input reached the Agent after the compaction',
        turn2.outcome === 'completed' && !turn2.compact && /READY/.test(turn2.reply),
        turn2,
      );
      const recall = s.send(`What is the project's code name? Reply with the code name only. Do not use any tool.`);
      const turn3 = await s.turnOf(recall);
      env.jsonl('observations.jsonl', {
        scenario: name,
        what: 'after the compaction the Agent was asked for the code name',
        word,
        reply: turn3.reply,
      });
      const { handedOnce, failedInputs } = ofSession(s.events);
      check(name, 'each event handed over once', handedOnce);
      check(
        name,
        'only the refused input failed, as session_compacting',
        failedInputs.length === 1 &&
          failedInputs[0]!.kind === 'input_failed' &&
          failedInputs[0]!.input === during &&
          failedInputs[0]!.error.code === 'session_compacting',
        failedInputs,
      );
    });
  }

  // ---- tasks --------------------------------------------------------------------------------------

  async function tasks(): Promise<void> {
    const name = 'claude.tasks';
    const listing = () => pidsOf(pgrep(`sleep ${ORPHAN_SLEEP_SECONDS}`));
    await live(
      'tasks',
      {
        policy: {
          tasks: {
            timeoutMs: 20 * 60_000,
            message: { text: 'Your background tasks ran too long and were stopped.', origin: 'sessions-real' },
          },
        },
      },
      async (s) => {
        try {
          if (!check(name, 'the session started', Boolean(await s.started().catch(() => undefined)))) return;
          const first = s.send(prompts.tasks(ORPHAN_SLEEP_SECONDS));
          const turn1 = await s.turnOf(first);
          check(
            name,
            'the first turn ended with a background task still running',
            turn1.outcome === 'completed' && turn1.backgroundTasks >= 1,
            turn1,
          );
          const stopped = await waitFor(
            'the orphan stopped',
            () => s.rows().find((row) => row.data.kind === 'background_stopped'),
            5 * 60_000,
          ).catch(() => undefined);
          check(
            name,
            'a background_stopped line appeared for the orphan',
            stopped !== undefined,
            s.rows().map((row) => row.data.kind),
          );
          // The Agent is woken by the stop and answers; then the session settles and nothing is left.
          await waitFor(
            'quiet',
            () =>
              sessions.get(s.id)?.working === false &&
              sessions.get(s.id)?.backgroundTasks === 0 &&
              s.ofKind('settled').length > 0,
            5 * 60_000,
          ).catch(() => undefined);
          const state = sessions.get(s.id)!;
          check(
            name,
            'no background task is left, the session is idle',
            state.backgroundTasks === 0 && !state.working,
            { backgroundTasks: state.backgroundTasks, working: state.working },
          );
          const problems = orphanProblems(s.rows());
          check(name, 'one orphan line and no message told to the Agent', problems.length === 0, problems);
          check(name, 'the sleep process is gone', listing().length === 0, listing());
          const { handedOnce, failedInputs } = ofSession(s.events);
          check(name, 'each event handed over once', handedOnce);
          check(name, 'no input failed or went unknown', failedInputs.length === 0, failedInputs);
        } finally {
          // A process the check's own agent started and the session did not stop: this script's, nothing else.
          for (const pid of listing()) process.kill(pid, 'SIGTERM');
        }
      },
    );
  }

  // ---- retry --------------------------------------------------------------------------------------

  async function retry(): Promise<void> {
    const name = 'claude.retry';
    // 1. The first start fails (its directory is not there); the same session is sent to again and starts.
    const missing = join(env.sandbox, 'claude.retry-late-repo');
    await live('retry', { cwd: missing, first: { text: prompts.ready } }, async (s) => {
      // A failed open can drop the queued send in the proxy, or the device can fail it during a start.
      // The original input must get a definitive failure in either case.
      const failed = await waitFor(
        'a failed start with the input',
        () => {
          const start = s.ofKind('start_failed').find((event) => event.error.code === 'path_not_found');
          return start &&
            s.firstInput &&
            (start.failed.includes(s.firstInput) ||
              s
                .ofKind('input_failed')
                .some((event) => event.input === s.firstInput && event.error.code === 'start_failed'))
            ? start
            : undefined;
        },
        env.turnMs,
      ).catch(() => undefined);
      if (
        !check(
          name,
          'the start failed and failed the queued input',
          failed !== undefined,
          s.events.map((event) => event.kind),
        )
      )
        return;
      check(
        name,
        'each failed start has an event of its own, with the error',
        new Set(s.ofKind('start_failed').map((event) => event.runSeq)).size === s.ofKind('start_failed').length &&
          s.ofKind('start_failed').every((event) => Boolean(event.error.code ?? event.error.message)),
        s.ofKind('start_failed').map((event) => ({ runSeq: event.runSeq, error: event.error.code })),
      );
      const state = sessions.get(s.id)!;
      check(name, 'the session ended without being dead (retryStart)', state.status === 'ended' && !state.dead, {
        status: state.status,
        dead: state.dead,
      });
      env.makeRepo(missing);
      const second = s.send(prompts.ready);
      const turn = await s.turnOf(second);
      check(
        name,
        'the second send started the session and the turn replied READY',
        turn.outcome === 'completed' && /READY/.test(turn.reply),
        turn,
      );
      check(
        name,
        'it started (not recovered) after the failure',
        s.ofKind('started').length === 1 && s.ofKind('recovered').length === 0,
        s.events.map((event) => event.kind),
      );
      check(
        name,
        'the failure and the start are different runs',
        s.ofKind('start_failed').every((event) => event.runSeq < s.ofKind('started')[0]!.runSeq),
        s.events.map((event) => `${event.kind}`),
      );
    });
    // 2. A session that ran a turn, stopped, and sent to again with fresh: the Agent starts over.
    await live('retry-fresh', {}, async (s) => {
      const word = `OSPREY-${Math.floor(1000 + Math.random() * 9000)}`;
      if (!check(name, 'fresh: the session started', Boolean(await s.started().catch(() => undefined)))) return;
      const first = s.send(prompts.remember(word));
      const turn1 = await s.turnOf(first);
      await s.settledAfter(turn1);
      const before = sessions.get(s.id)!.agentSessionId;
      await s.stop();
      const again = s.send(prompts.recall, { fresh: true });
      const turn2 = await s.turnOf(again);
      const after = sessions.get(s.id)!.agentSessionId;
      check(name, 'fresh: a new Agent session, not a resume', Boolean(before) && Boolean(after) && before !== after, {
        before,
        after,
      });
      check(
        name,
        'fresh: it started (not recovered)',
        s.ofKind('started').length === 2 && s.ofKind('recovered').length === 0,
        s.events.map((event) => event.kind),
      );
      check(
        name,
        'fresh: the Agent does not remember the code word',
        turn2.outcome === 'completed' && !turn2.reply.includes(word) && /UNKNOWN/.test(turn2.reply),
        turn2,
      );
    });
  }

  // ---- forget -------------------------------------------------------------------------------------

  async function forget(): Promise<void> {
    const name = 'claude.forget';
    const devices = createDeviceReader({ path: join(env.stateDir, 'sessions.sqlite'), serverDb: runtime.db });
    try {
      await live('forget', {}, async (s) => {
        if (!check(name, 'the session started', Boolean(await s.started().catch(() => undefined)))) return;
        const turn = await s.turnOf(s.send(prompts.ready));
        await s.settledAfter(turn);
        await s.stop();
        const store = devices.store(s.id);
        const secret = () =>
          store.ok ? store.value.db.select().from(asSecrets).where(eq(asSecrets.sessionId, s.id)).all().length : -1;
        check(
          name,
          'before forgetting, the device keeps the session, attached, with a credential',
          store.ok &&
            store.value.db
              .select()
              .from(asSync)
              .where(and(eq(asSync.sessionId, s.id), eq(asSync.detached, false)))
              .all().length === 1,
          store.ok ? undefined : store.reason,
        );
        tx((write) => sessions.forget(write, s.id));
        check(
          name,
          'on the Server the session is gone at once',
          sessions.get(s.id) === undefined && s.rows().length === 0,
        );
        const detached = await waitFor(
          'the device marked it detached',
          () =>
            store.ok &&
            store.value.db
              .select()
              .from(asSync)
              .where(and(eq(asSync.sessionId, s.id), eq(asSync.detached, true)))
              .get(),
          60_000,
        ).catch(() => undefined);
        check(
          name,
          'the device marked the session detached, with the time',
          detached !== undefined && Boolean(detached.detachedAt),
          detached,
        );
        check(name, 'the device deleted its credential', secret() === 0, { credentialRows: secret() });
      });
    } finally {
      devices.close();
    }
  }

  // ---- cli ----------------------------------------------------------------------------------------

  async function cli(): Promise<void> {
    const name = 'claude.cli';
    const path = join(env.sandbox, 'bin', 'vibench');
    // The stand-in: the real command line reads Issues, which a session of the package is not yet (its credential is
    // not taken by /agent/v1 before step B). It carries what the real one would: the three variables and the read.
    writeFileSync(
      path,
      `#!/bin/sh\nexec curl -sS --noproxy '*' -H "X-Vibench-Session: $VIBENCH_SESSION" -H "Authorization: Bearer $VIBENCH_SESSION_AUTH" "$VIBENCH_URL${CLI_PATH}"\n`,
    );
    chmodSync(path, 0o755);
    await live(
      'cli',
      { launch: { permissions: 'read_with_cli', cli: path, cliEnv: true, retryStart: true } },
      async (s) => {
        // One wait for both: the loser of a race would go on polling and hold the process up until it times out.
        const started = await waitFor<SessionsEvent>(
          'a start',
          () => s.ofKind('started')[0] ?? s.ofKind('start_failed')[0],
          env.turnMs,
        );
        if (!check(name, 'the session started', started.kind === 'started', started)) return;
        const turn = await s.turnOf(s.send(prompts.cli(path)));
        check(
          name,
          'the turn replied with the marker the Server answered',
          turn.outcome === 'completed' && turn.reply.includes(env.cliMarker),
          turn,
        );
        const calls = env.cliCalls().filter((call) => call.session === s.id);
        check(
          name,
          'the Server was read once with this session’s credential',
          calls.length === 1 && calls[0]!.credential === 'ok',
          calls,
        );
        const { handedOnce, failedInputs } = ofSession(s.events);
        check(name, 'each event handed over once', handedOnce);
        check(name, 'no input failed or went unknown', failedInputs.length === 0, failedInputs);
      },
    );
  }

  // ---- image --------------------------------------------------------------------------------------

  async function image(): Promise<void> {
    const name = `${env.agent}.image`;
    const path = join(env.sandbox, 'two-halves.png');
    writeFileSync(path, redBluePng());
    let first = '';
    await live(
      'image',
      { first: { text: prompts.image, options: { images: [{ path, mime: 'image/png' }] } } },
      async (s) => {
        const turn = await waitFor('the first turn', () => s.ofKind('turn_ended')[0], env.turnMs).catch(
          () => undefined,
        );
        if (
          !check(
            name,
            'the first message with the picture got a turn',
            turn !== undefined,
            s.events.map((event) => event.kind),
          )
        )
          return;
        first = turn!.reply;
        check(
          name,
          'the Agent named the colours in the picture: red, blue',
          turn!.outcome === 'completed' && /red/i.test(first) && /blue/i.test(first),
          turn,
        );
        check(
          name,
          'red comes before blue (the left half is red)',
          first.toLowerCase().indexOf('red') < first.toLowerCase().indexOf('blue'),
          first,
        );
        const { handedOnce, failedInputs } = ofSession(s.events);
        check(name, 'each event handed over once', handedOnce);
        check(name, 'no input failed or went unknown', failedInputs.length === 0, failedInputs);
      },
    );
  }

  return { ask, plan, compact, tasks, retry, forget, cli, image };
}
