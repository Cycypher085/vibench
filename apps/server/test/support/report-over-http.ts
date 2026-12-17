/**
 * The real Reporter driven from outside: a working turn ends, the Server starts the Reporter, the
 * report goes in through /agent/v1/reports with the Reporter's own credential, and the Reporter's turn
 * ends. Nothing here reads or writes the Server's tables, so the tests that use it do not depend on how
 * sessions are run or stored.
 */
import { createHash } from 'node:crypto';
import type { Hello } from '@vibench/protocol';
import { expect } from '@vibench/test-kit';
import type { Config } from '../../src/config.ts';
import type { RuntimeOptions } from '../../src/runtime.ts';
import { runEngine, settles, settlesThere } from './engine.ts';
import type { FakeDispatcher } from './fake-dispatcher.ts';
import { type IssueInput, type TestServer, getIssue, startSession, startTestServer, waitFor } from './harness.ts';
import { started as startedHere } from './queue.ts';

export const CLI = '/Users/me/.vibench/bin/vibench';
export const CWD = '/Users/me/Code/demo';

export function installCli(dispatcher: FakeDispatcher, path = CLI): void {
  dispatcher.files.set(path, { bytes: new Uint8Array([1]), modifiedAt: new Date().toISOString() });
}

/** session.stop as the real dispatcher does it: the requests its process waits on are cancelled, then it ends. */
export function stopsProcesses(dispatcher: FakeDispatcher): void {
  dispatcher.on('session.stop', (command) => {
    const { sessionId } = command.payload;
    for (const requestId of dispatcher.pendingRequests(sessionId))
      dispatcher.emit('event.session.request_cancelled', {
        sessionId,
        payload: { requestId, reason: 'stopped' },
      } as never);
    dispatcher.emit('event.session.ended.stopped', { sessionId });
    return { kind: 'result', name: command.name, ok: true, payload: {} };
  });
}

export interface Bench {
  server: TestServer;
  dispatcher: FakeDispatcher;
  project: any;
  issue: any;
  sessionId: string;
}

export interface BenchOptions {
  config?: Partial<Config>;
  runtime?: Partial<RuntimeOptions>;
  /** false: the device has no command line. */
  cli?: boolean;
  /** Overrides of the device's hello. */
  hello?: Partial<Hello>;
  /** Scripts the device before the issue is started. */
  prepare?: (dispatcher: FakeDispatcher) => void;
}

/** A server with the real Reporter, its dispatcher, and a started issue. */
export async function reportingBench(input: IssueInput = {}, options: BenchOptions = {}): Promise<Bench> {
  const server = await startTestServer(options.config, undefined, { testReporter: (real) => real, ...options.runtime });
  const dispatcher = await server.connectDispatcher(options.hello ? { hello: options.hello } : {});
  stopsProcesses(dispatcher);
  if (options.cli !== false) installCli(dispatcher);
  options.prepare?.(dispatcher);
  expect(
    (await server.api.put('/api/side-agent-settings', { agent: 'claude', model: 'claude-opus-5-5', effort: null }))
      .status,
  ).toBe(200);
  const running = await startSession(server, { verificationMode: 'off', ...input }, dispatcher);
  return { server, ...running };
}

const bashCall = (id: string, command = 'echo ok') => ({
  type: 'assistant',
  message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] },
});

export async function say(
  dispatcher: FakeDispatcher,
  sessionId: string,
  message: Record<string, unknown>,
): Promise<void> {
  const event = dispatcher.emitMessage(sessionId, message);
  await dispatcher.waitForAck(sessionId, event.seq);
}

/**
 * The turn ends and the session settles: the old way's idle check runs at once in the tests (idleCheckMs 0); on the
 * device engine the device's tick settles it (I28), as settles does.
 */
export async function endTurn(dispatcher: FakeDispatcher, sessionId: string, fixture = 'event.session.message.result') {
  const event = dispatcher.emit(fixture, { sessionId });
  await dispatcher.waitForAck(sessionId, event.seq);
  settlesThere(dispatcher);
  return event;
}

let calls = 0;
/** A turn that did something to report, ending normally. */
export async function workTurn(dispatcher: FakeDispatcher, sessionId: string): Promise<void> {
  await say(dispatcher, sessionId, bashCall(`work_${++calls}`));
  await endTurn(dispatcher, sessionId);
}

/** The session's process says it started (queue.ts started: on the device engine, after it the first words are given). */
export const started = (dispatcher: FakeDispatcher, sessionId: string): Promise<void> => startedHere(dispatcher, sessionId);

export const reporterStarts = (dispatcher: FakeDispatcher) =>
  dispatcher.commandsNamed('session.start').filter((command) => command.payload.permissions === 'read_with_cli');

export interface ReporterRun {
  id: string;
  /** The payload of its session.start. */
  start: any;
}

/**
 * Waits for the Reporter session.start number index (from 0), without reporting it started. Its start has the prompt
 * (the first words): on the device engine they go as the session's first input.
 */
async function reporterCommand(dispatcher: FakeDispatcher, index = 0): Promise<ReporterRun> {
  const command = await waitFor(() => reporterStarts(dispatcher)[index], `Reporter ${index}`);
  const id: string = command.payload.sessionId;
  if (runEngine() === 'legacy') return { id, start: command.payload };
  const first = await waitFor(
    () => dispatcher.commandsNamed('sessions.send').find((c) => c.payload.sessionId === id),
    `the first words of Reporter ${index}`,
  );
  return { id, start: { ...command.payload, prompt: first.payload.text } };
}

export async function startReporter(dispatcher: FakeDispatcher, index = 0): Promise<ReporterRun> {
  const run = await reporterCommand(dispatcher, index);
  await started(dispatcher, run.id);
  return run;
}

export interface GivenFile {
  path: string;
  content: string | Uint8Array;
}

/** The manifest entry of a file that is on the device. */
function fileOn(
  dispatcher: FakeDispatcher,
  path: string,
  content: string | Uint8Array,
  name = path.split('/').pop()!,
) {
  const bytes = Buffer.from(content);
  dispatcher.files.set(path, { bytes, modifiedAt: new Date().toISOString() });
  return { path, name, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), modifiedAt: null };
}

/** POST /agent/v1/reports as the command line of the Reporter does. parts: the content of the small files. */
export async function postReport(
  server: TestServer,
  run: ReporterRun,
  manifest: Record<string, unknown>,
  parts: GivenFile[] = [],
) {
  const form = new FormData();
  form.set('manifest', JSON.stringify(manifest));
  for (const part of parts) form.append('content', new File([Buffer.from(part.content)], part.path));
  const response = await fetch(`${server.url}/agent/v1/reports`, {
    method: 'POST',
    headers: {
      'X-Vibench-Session': run.start.env.VIBENCH_SESSION,
      Authorization: `Bearer ${run.start.env.VIBENCH_SESSION_AUTH}`,
    },
    body: form,
  });
  return { status: response.status, body: (await response.json()) as any };
}

export const reportOf = async (server: TestServer, sessionId: string) =>
  (await server.api.get(`/api/sessions/${sessionId}`)).body.session.report;

export async function waitForReport(
  server: TestServer,
  sessionId: string,
  status: 'reporting' | 'reported' | 'failed',
) {
  return waitFor(async () => {
    const report = await reportOf(server, sessionId);
    return report?.status === status && report;
  }, `report ${status} of ${sessionId}`);
}

export interface Report {
  development?: 'done' | 'unfinished' | 'none';
  verification?: 'done' | 'none';
  verdict?: 'pass' | 'fail' | 'needs_user';
  confirmItems?: string[];
  conclusion?: string;
  title?: string;
  sessionTitle?: string;
  summary?: string;
  /** Files by role, as [path in the working directory or absolute, content]. */
  report?: string;
  reviewReport?: string;
  plan?: [string, string];
  evidence?: [string, string][];
  artifacts?: [string, string][];
}

/** Turns a Report into the manifest and parts, putting its files on the device. */
export function reportRequest(dispatcher: FakeDispatcher, given: Report, cwd = CWD) {
  const parts: GivenFile[] = [];
  const file = (path: string, content: string, name?: string) => {
    const absolute = path.startsWith('/') ? path : `${cwd}/${path}`;
    parts.push({ path: absolute, content });
    return fileOn(dispatcher, absolute, content, name);
  };
  const { report, reviewReport, plan, evidence, artifacts, ...facts } = given;
  const manifest = {
    verification: 'none',
    conclusion: '回合结论',
    ...facts,
    ...(report === undefined ? {} : { report: file('report.md', report) }),
    ...(reviewReport === undefined ? {} : { reviewReport: file('review.md', reviewReport) }),
    ...(plan ? { plan: file(...plan) } : {}),
    ...(evidence ? { evidence: evidence.map(([path, content]) => file(path, content)) } : {}),
    ...(artifacts ? { artifacts: artifacts.map(([path, content]) => file(path, content)) } : {}),
  };
  return { manifest, parts };
}

/**
 * The Reporter (the index-th of the test) starts, submits and ends; resolves once the subject session
 * shows the report applied.
 */
export async function report(bench: Bench, sessionId: string, given: Report, index = 0): Promise<ReporterRun> {
  // On the device engine the Reporter begins once the session has settled (I28).
  settles(bench.server, bench.dispatcher);
  const run = await startReporter(bench.dispatcher, index);
  const { manifest, parts } = reportRequest(bench.dispatcher, given, run.start.cwd);
  const response = await postReport(bench.server, run, manifest, parts);
  expect(response.body).toMatchObject({ report: { staged: true } });
  // Its own settling is not waited for (the report is applied at the end), and the clock stays where the report took effect.
  const end = bench.dispatcher.emit('event.session.message.result', { sessionId: run.id });
  await bench.dispatcher.waitForAck(run.id, end.seq);
  await waitForReport(bench.server, sessionId, 'reported');
  return run;
}

/** workTurn of the session followed by its report. */
export async function turnReported(bench: Bench, sessionId: string, given: Report, index = 0): Promise<ReporterRun> {
  await workTurn(bench.dispatcher, sessionId);
  return report(bench, sessionId, given, index);
}

export const issueOf = (bench: Bench) => getIssue(bench.server, bench.issue.id);
export const submissionsOf = async (bench: Bench): Promise<any[]> =>
  (await bench.server.api.get(`/api/issues/${bench.issue.id}/submissions`)).body.submissions;

/**
 * The session.start of the session that takes over (not a Reporter), the index-th of the test counting
 * the issue's first one as 0, with its first words as prompt (on the device engine they are the session's first
 * input, not part of the start). With running, its process reports it started.
 */
export async function nextSession(bench: Bench, index: number, running = true): Promise<any> {
  const command = await waitFor(
    () => bench.dispatcher.commandsNamed('session.start').filter((c) => c.payload.permissions !== 'read_with_cli')[index],
    `working session ${index}`,
  );
  const { sessionId } = command.payload;
  if (running) await started(bench.dispatcher, sessionId);
  if (runEngine() === 'legacy') return command.payload;
  const first = await waitFor(
    () => bench.dispatcher.commandsNamed('sessions.send').find((c) => c.payload.sessionId === sessionId),
    `the first words of ${sessionId}`,
  );
  return { ...command.payload, prompt: first.payload.text, ...(first.payload.images ? { images: first.payload.images } : {}) };
}

/**
 * Lets what a session does once it has been quiet pass: the Server's own check (10 s, run with
 * idleCheckMs 0 in the tests) and the tick of the device's sessions.
 */
export function settle(bench: Bench): void {
  bench.server.clock.advance(11_000);
  bench.dispatcher.tick();
}
