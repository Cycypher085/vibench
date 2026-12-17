// How long can a question wait for its answer? The compiled binary connects to the fake server
// from the tests, drives a real claude session that asks one question, and the answer is held
// back for the given number of minutes. Then it is sent, and the check is that claude carries on
// and uses it. The connection between the binary and the fake server stays up the whole time, as
// it would in real use.
//
//   pnpm build && mise exec -- bun run scripts/long-hold.ts --minutes 60 [--out <dir>] [--binary <path>]
//
// Not part of any test suite: it takes as long as the hold. It keeps the machine awake with
// `caffeinate -i` while it runs. A result of "broken" is a valid outcome: the timeline records
// when and how, and nothing is retried.
//
// Writes into <out> (default tmp/long-hold/<timestamp>/): timeline.log (one line per step and a
// heartbeat every minute), events.jsonl (every session notification with its arrival time), summary.json,
// dispatcher.stderr.log, caffeinate.txt and claude's session records (transcripts/).
import { spawn, type ChildProcess } from 'node:child_process';
import {
  appendFileSync,
  copyFileSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { RealSessions } from './real-sessions.ts';
import { archiveTranscripts } from '../test/support/transcripts.ts';
import { claudeProxy } from '../test/support/claude-proxy.ts';

const { values: args } = parseArgs({
  options: {
    minutes: { type: 'string' },
    out: { type: 'string' },
    binary: { type: 'string', default: 'dist/vibench-dispatcher' },
  },
});
if (!args.minutes) throw new Error('--minutes is required');
const HOLD_MS = Number(args.minutes) * 60_000;
const MODEL = process.env.VIBENCH_REAL_MODEL ?? 'claude-sonnet-5';
const outDir = resolve(args.out ?? join('tmp', 'long-hold', new Date().toISOString().replace(/[:.]/g, '-')));
mkdirSync(outDir, { recursive: true });
const SESSION = 'as_long_hold';
const CHOICE = 'Cascade';
const PROMPT =
  '先用 AskUserQuestion 工具问我一个问题：这次的代号用哪个。给三个选项，label 分别是 Aurora、Borealis、Cascade。' +
  '拿到我的回答之后，用 Write 工具创建文件 choice.txt，内容只有我选的那个词，然后用一句话告诉我你写了什么。';

const t0 = Date.now();
let holdStart = 0;

function clock(): string {
  const now = new Date();
  const elapsed = (Date.now() - t0) / 60_000;
  const held = holdStart ? `  hold ${((Date.now() - holdStart) / 60_000).toFixed(2)}m` : '';
  return `${now.toISOString()} (${now.toLocaleTimeString('en-GB')} local)  +${elapsed.toFixed(2)}m${held}`;
}

function log(line: string) {
  const text = `${clock()}  ${line}`;
  console.log(text);
  appendFileSync(join(outDir, 'timeline.log'), text + '\n');
}

function cleanEnv(extra: Record<string, string>): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env))
    if (!key.startsWith('CLAUDE') && !key.startsWith('VIBENCH_') && value !== undefined) env[key] = value;
  return { ...env, ...extra };
}

function sandboxRepo(): string {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-hold-')));
  writeFileSync(join(dir, 'README.md'), '# sandbox\n');
  for (const gitArgs of [
    ['init', '-q', '-b', 'main'],
    ['add', '.'],
    ['-c', 'user.email=t@e', '-c', 'user.name=t', 'commit', '-q', '-m', 'init'],
  ]) {
    Bun.spawnSync(['git', ...gitArgs], { cwd: dir });
  }
  return dir;
}

function claudeProcesses(cwd: string): string[] {
  const ps = Bun.spawnSync(['ps', '-eo', 'pid,command']).stdout.toString();
  const pids = ps
    .split('\n')
    .filter((line) => line.includes('--permission-prompt-tool stdio'))
    .map((l) => l.trim().split(/\s+/)[0]!);
  return pids.filter((pid) =>
    Bun.spawnSync(['lsof', '-a', '-p', pid, '-d', 'cwd', '-Fn']).stdout.toString().includes(cwd),
  );
}

async function exited(child: ChildProcess): Promise<number | null> {
  if (child.exitCode !== null || child.signalCode !== null) return child.exitCode;
  return new Promise((done) => child.once('exit', (code) => done(code)));
}

const summary: Record<string, unknown> = {
  holdMinutes: Number(args.minutes),
  model: MODEL,
  caffeinate: 'caffeinate -i -w <pid of this script>',
  startedAt: new Date(t0).toISOString(),
};
let child: ChildProcess | undefined;
let repo = '';
let root = '';
let probe: RealSessions | undefined;

async function main() {
  const source = resolve(args.binary!);
  if (!existsSync(source)) throw new Error(`binary not found: ${source}; run pnpm build first`);
  root = realpathSync(mkdtempSync(join(tmpdir(), 'vibench-hold-root-')));
  repo = sandboxRepo();
  // A copy of its own, so that a later `pnpm build` cannot replace the binary under the running process.
  const binary = join(root, 'vibench-dispatcher');
  copyFileSync(source, binary);
  Bun.spawnSync(['chmod', '+x', binary]);

  const caffeinate = Bun.spawn(['caffeinate', '-i', '-w', String(process.pid)]);
  writeFileSync(join(outDir, 'caffeinate.txt'), `caffeinate -i -w ${process.pid}  (pid ${caffeinate.pid})\n`);
  const version = Bun.spawnSync(['claude', '--version']).stdout.toString().trim();
  summary.claudeVersion = version;
  log(`hold ${args.minutes} min, model ${MODEL}, claude ${version}, caffeinate pid ${caffeinate.pid}`);
  log(`sandbox ${repo}  binary ${binary}  out ${outDir}`);

  const eventsFile = join(outDir, 'events.jsonl');
  const sessions = new RealSessions(undefined, (event) => {
    appendFileSync(eventsFile, JSON.stringify({ receivedAt: new Date().toISOString(), event }) + '\n');
    if (event.sessionId === SESSION && holdStart)
      log(`event #${event.id} ${event.event} ${JSON.stringify(event.payload).slice(0, 200)}`);
  });
  probe = sessions;
  const { server } = sessions;
  let lastPing = Date.now();
  let maxPingGap = 0;
  server.tapPing = () => {
    maxPingGap = Math.max(maxPingGap, Date.now() - lastPing);
    lastPing = Date.now();
  };

  const emptyConfig = join(root, 'empty.toml');
  writeFileSync(emptyConfig, '');
  child = spawn(binary, [], {
    cwd: root,
    env: cleanEnv({
      VIBENCH_SERVER_URL: server.url,
      VIBENCH_DISPATCHER_TOKEN: server.token,
      VIBENCH_DISPATCHER_ID: 'dsp_hold',
      VIBENCH_DISPATCHER_NAME: 'hold',
      // The binary refuses ~/.vibench (P1); cleanEnv dropped the outer VIBENCH_*, the proxy is picked explicitly.
      VIBENCH_HOME: join(root, 'vibench-home'),
      VIBENCH_CLAUDE_PROXY: claudeProxy(),
      VIBENCH_WORKTREE_ROOT: join(root, 'worktrees'),
      VIBENCH_STATE_DIR: join(root, 'state'),
      VIBENCH_DISPATCHER_CONFIG: emptyConfig,
      VIBENCH_LOG_LEVEL: 'debug',
    }),
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  child.stderr!.pipe(createWriteStream(join(outDir, 'dispatcher.stderr.log')));
  child.once('exit', (code, signal) => log(`dispatcher exited code=${code} signal=${signal}`));
  log(`dispatcher pid ${child.pid}`);

  await server.waitFor(() => server.hellos[0], 'hello', 15_000);
  log(`hello, claude ${JSON.stringify(server.hellos[0]!.claude)}`);
  await sessions.wait(() => sessions.synced > 0, 'session sync', 15_000);
  await sessions.open(SESSION, repo, MODEL, { requests: 'ask' });
  await sessions.send(SESSION, PROMPT);
  const started = await sessions.event(SESSION, 'started');
  log(`started ${JSON.stringify(started)}`);

  const req = await sessions.request(SESSION);
  holdStart = Date.now();
  summary.questionAt = new Date(holdStart).toISOString();
  log(`question received: ${req.toolName} ${req.requestId} ${JSON.stringify(req.input).slice(0, 300)}`);
  const question = req.request.kind === 'question' ? req.request.questions?.[0] : undefined;
  if (req.toolName !== 'AskUserQuestion' || question === undefined)
    throw new Error(`expected AskUserQuestion, got ${req.toolName}`);
  const claudePids = claudeProcesses(repo);
  log(`claude pid(s) ${claudePids.join(',')}; holding the answer for ${args.minutes} min`);
  summary.claudePids = claudePids;

  // ---- the hold
  const requestMark = sessions.events.length;
  let broken: string | undefined;
  let nextBeat = holdStart + 60_000;
  let nextProcessCheck = holdStart + 15_000;
  let connections = server.connections;
  while (Date.now() - holdStart < HOLD_MS) {
    await Bun.sleep(1000);
    const after = sessions.events.slice(requestMark).filter((event) => event.sessionId === SESSION);
    const fatal = after.find((e) => e.event === 'request_closed' || e.event === 'ended');
    if (child.exitCode !== null || child.signalCode !== null)
      broken = `dispatcher exited (${child.exitCode ?? child.signalCode})`;
    else if (fatal) broken = `${fatal.event} ${JSON.stringify(fatal.payload)}`;
    else if (Date.now() >= nextProcessCheck) {
      nextProcessCheck += 15_000;
      if (claudeProcesses(repo).length === 0) broken = 'claude process is gone';
    }
    if (server.connections !== connections) {
      log(`dispatcher reconnected: connections ${connections} -> ${server.connections}`);
      connections = server.connections;
    }
    if (Date.now() - lastPing > 60_000 && !summary.pingGapOver60sAt) {
      summary.pingGapOver60sAt = new Date().toISOString();
      log(`no ping for ${Math.round((Date.now() - lastPing) / 1000)}s: the real server would drop the connection`);
    }
    if (broken) break;
    if (Date.now() >= nextBeat) {
      nextBeat += 60_000;
      log(
        `heartbeat: dispatcher alive, connected=${server.connected} connections=${server.connections} ` +
          `pings=${server.pings} maxPingGap=${(maxPingGap / 1000).toFixed(1)}s claude=${claudeProcesses(repo).join(',')} ` +
          `events since question=${after.length}`,
      );
    }
  }
  const heldMs = Date.now() - holdStart;
  summary.heldMinutes = +(heldMs / 60_000).toFixed(2);
  summary.connections = server.connections;
  summary.pings = server.pings;
  summary.maxPingGapSeconds = +(maxPingGap / 1000).toFixed(1);
  if (broken) {
    summary.brokenDuringHold = broken;
    log(`BROKEN during the hold after ${summary.heldMinutes} min: ${broken}`);
  }

  // ---- the answer
  const label = question.options.find((option) => option.label === CHOICE)?.label;
  if (label === undefined) throw new Error(`the question did not offer ${CHOICE}`);
  const mark = sessions.events.length;
  const existingItems = new Set(sessions.items(SESSION).map(({ id }) => id));
  const answerAt = Date.now();
  summary.answeredAt = new Date(answerAt).toISOString();
  log(`answering ${JSON.stringify(label)}`);
  try {
    await sessions.answer(SESSION, req, label);
    summary.answerResult = 'ok';
  } catch (error) {
    summary.answerResult = String(error);
    throw error;
  }

  let firstAssistantAt: number | undefined;
  const turnEnd = await sessions
    .wait(
      () => {
        if (!firstAssistantAt && sessions.items(SESSION).some(({ id, data }) =>
          !existingItems.has(id) && (data.kind === 'assistant_text' || data.kind === 'tool_call')))
          firstAssistantAt = Date.now();
        return sessions.events.slice(mark).find((event) => event.sessionId === SESSION &&
          (event.event === 'turn_ended' || event.event === 'ended'));
      },
      'turn end after the answer',
      15 * 60_000,
    )
    .catch(() => undefined);
  const endAt = Date.now();
  if (firstAssistantAt) summary.firstAssistantAt = new Date(firstAssistantAt).toISOString();
  summary.turnEndAt = turnEnd ? new Date(endAt).toISOString() : null;

  const choiceFile = join(repo, 'choice.txt');
  const written = existsSync(choiceFile) ? readFileSync(choiceFile, 'utf8') : null;
  summary.turnEnd = turnEnd ? `${turnEnd.event} ${JSON.stringify(turnEnd.payload)}` : 'no reaction within 15 min';
  summary.choiceFile = written;
  summary.resultText = turnEnd?.payload.reply;
  const usedAnswer = turnEnd?.event === 'turn_ended' && turnEnd.payload.outcome === 'completed' && written === label;
  summary.verdict = !broken && usedAnswer ? 'stable' : 'broken';
  log(
    `turn end: ${summary.turnEnd}; first assistant ${firstAssistantAt ? `${((firstAssistantAt - answerAt) / 1000).toFixed(1)}s` : 'none'} ` +
      `after the answer, result ${turnEnd ? `${((endAt - answerAt) / 1000).toFixed(1)}s` : 'none'}; choice.txt=${JSON.stringify(written)}`,
  );
  log(`VERDICT ${summary.verdict}${usedAnswer ? ' (claude carried on and used the answer)' : ''}`);

  // ---- tear down
  const stopped = await sessions.command('sessions.stop', { sessionId: SESSION, commandId: crypto.randomUUID() }).then(() => 'ok', String);
  log(`sessions.stop ${stopped}`);
  child.kill('SIGTERM');
  log(`dispatcher exit code ${await exited(child)}`);
  await Bun.sleep(500);
  summary.leftoverClaude = claudeProcesses(repo);
  summary.protocolViolations = server.violations.length;
}

let finishing = false;

async function finish(code: number) {
  if (finishing) return;
  finishing = true;
  if (child && child.exitCode === null && child.signalCode === null) {
    child.kill('SIGTERM');
    await exited(child);
  }
  probe?.stop();
  if (repo) summary.transcripts = archiveTranscripts([repo], join(outDir, 'transcripts'));
  summary.finishedAt = new Date().toISOString();
  writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2) + '\n');
  if (repo) rmSync(repo, { recursive: true, force: true });
  if (root) rmSync(root, { recursive: true, force: true });
  process.exit(code);
}

for (const signal of ['SIGINT', 'SIGTERM'] as const)
  process.on(signal, () => {
    log(`received ${signal}, cleaning up`);
    summary.aborted = signal;
    void finish(2);
  });

main()
  .then(() => finish(summary.verdict === 'stable' ? 0 : 1))
  .catch((error) => {
    log(`aborted: ${error?.stack ?? error}`);
    summary.error = String(error);
    return finish(1);
  });
