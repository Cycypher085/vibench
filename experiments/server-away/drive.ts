// 在运行中的 pnpm stack 上，让 Coordinator 的 Worker / Router 干到一半，停 Server 若干秒再起来，
// 把 claude 的表现和证据收到一个目录。用法和参数见 README.md。
//
//   VIBENCH_STACK_STATE=<stack.json> node drive.ts run <W|R> --out <目录> [--away 30] [--timeout 600] [--settle 60]
//   VIBENCH_STACK_STATE=<stack.json> node drive.ts collect <Coordinator ID> --out <目录> [--kill ISO] [--start ISO]
//
// 只用 stack 和试验台的正式命令与 HTTP 接口，不改产品代码。
import { spawn } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { Api } from '../../apps/e2e/src/api.ts';
import { analyze, toMarkdown } from './analyze.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '../..');
const E2E = join(ROOT, 'apps/e2e');
const SERVER_APP = join(ROOT, 'apps/server');

// ---- 场景的原话（报告里照抄这里） ----

export const WORKER_TEXT =
  '依次做 6 步，不要合并，不要放到后台，不要用子 agent。第 1 步：先用 Bash 运行 `sleep 15; echo step-1`，再调用 add_task_note 给这个 Task 记一句「step 1 done」。第 2 步到第 6 步同样：Bash 运行 `sleep 15; echo step-N`，再用 add_task_note 记一句「step N done」（N 换成步骤号）。6 步都做完后只回复：全部完成。';

export const SAY = {
  W: `先建一个 Task，标题「六步记录」，内容写「按 Worker 的指示依次做 6 步并逐步记录」。再开一个 role 为 execute 的 Worker，名字叫 stepper，把这个 Task 交给它，并把下面这段话原样交给它：\n${WORKER_TEXT}\n开好之后你只回复：已开。`,
  R: '一个一个来，不要并行调用工具：依次创建 8 个 Task，标题 t1 到 t8，内容都写「x」，每创建一个之后调用一次 read_status。全部做完只回复：完成',
} as const;

type Scenario = keyof typeof SAY;

// ---- 小工具 ----

const now = () => new Date().toISOString();

interface Run {
  code: number | null;
  out: string;
  err: string;
  startedAt: string;
  endedAt: string;
}

function sh(command: string, args: string[], cwd: string): Promise<Run> {
  return new Promise((done) => {
    const startedAt = now();
    const child = spawn(command, args, { cwd, env: process.env });
    let out = '';
    let err = '';
    child.stdout.on('data', (d: Buffer) => (out += d));
    child.stderr.on('data', (d: Buffer) => (err += d));
    child.on('close', (code) => done({ code, out, err, startedAt, endedAt: now() }));
  });
}

const node = (script: string, args: string[]) => sh('mise', ['exec', '--', 'node', script, ...args], E2E);
const stackCmd = (...args: string[]) => node('scripts/stack.ts', args);
const benchCmd = (...args: string[]) => node('src/coordinator-bench.ts', args);

interface StackState {
  serverUrl: string;
  username: string;
  password: string;
  logDir: string;
  root: string;
  claude: { version: string };
}

function stackState(): StackState {
  const file = process.env.VIBENCH_STACK_STATE;
  if (!file) throw new Error('要设 VIBENCH_STACK_STATE，指向 pnpm stack up 用的状态文件');
  return JSON.parse(readFileSync(file, 'utf8')) as StackState;
}

async function login(): Promise<{ api: Api; state: StackState }> {
  const state = stackState();
  const api = new Api(state.serverUrl);
  await api.login(state.username, state.password);
  return { api, state };
}

// ---- 观测 ----

// 只取判断要用的字段。http 类型不在这里重声明，按形状读。
interface Detail {
  lastSeq: number | null;
  tasks: { n: number; status: string; notes: { text: string; at: string }[] }[];
  workers: { name: string; currentSession: { id: string } | null; sessions: { id: string }[] }[];
  workerStates: { name: string; state: { state: string } | null; activity: { text: string } | null }[];
  router: { state: string; session: { id: string } | null; sessions: { id: string }[]; pending: { count: number } };
}

class Timeline {
  readonly file: string;
  constructor(file: string) {
    this.file = file;
  }
  add(kind: string, data: Record<string, unknown> = {}): void {
    const line = JSON.stringify({ at: now(), kind, ...data });
    appendFileSync(this.file, `${line}\n`);
    console.log(`${now().slice(11, 23)} ${kind} ${Object.keys(data).length ? JSON.stringify(data) : ''}`);
  }
}

/** 一行摘要：变了就记进时间线。 */
function digest(detail: Detail): string {
  const w = detail.workerStates.map((s) => `${s.name}:${s.state?.state ?? '-'}:${s.activity?.text ?? ''}`).join(',');
  const t = detail.tasks.map((x) => `T${x.n}:${x.status}:${x.notes.length}`).join(',');
  return `router=${detail.router.state}/pending${detail.router.pending.count} seq=${detail.lastSeq} tasks=[${t}] workers=[${w}]`;
}

async function readDetail(api: Api, id: string): Promise<Detail | null> {
  try {
    return await api.ok<Detail>('GET', `/api/coordinators/${id}`);
  } catch {
    return null;
  }
}

/** 每秒读一次，直到 until 为真或超时；变化写进时间线。读不到（Server 不在）记一次。 */
async function poll(
  api: Api,
  id: string,
  line: Timeline,
  until: (d: Detail) => boolean,
  timeoutMs: number,
  everyMs = 1000,
): Promise<Detail | null> {
  const deadline = Date.now() + timeoutMs;
  let last = '';
  let down = false;
  while (Date.now() < deadline) {
    const detail = await readDetail(api, id);
    if (!detail) {
      if (!down) line.add('poll-unreachable');
      down = true;
    } else {
      if (down) line.add('poll-reachable');
      down = false;
      const text = digest(detail);
      if (text !== last) line.add('state', { digest: text });
      last = text;
      if (until(detail)) return detail;
    }
    await sleep(everyMs);
  }
  return null;
}

// ---- 场景 ----

const argsOf = (args: string[]) =>
  parseArgs({
    args,
    allowPositionals: true,
    options: {
      out: { type: 'string' },
      away: { type: 'string', default: '30' },
      timeout: { type: 'string', default: '600' },
      settle: { type: 'string', default: '60' },
      text: { type: 'string' },
      kill: { type: 'string' },
      start: { type: 'string' },
    },
  });

function trigger(scenario: Scenario): (d: Detail) => boolean {
  if (scenario === 'W') {
    // 第 1 步的 note 已记上，Worker 正在第 2 步的 sleep 里。
    return (d) =>
      (d.tasks[0]?.notes.length ?? 0) >= 1 &&
      d.workerStates.some((s) => s.state?.state === 'working' && (s.activity?.text ?? '').includes('step-2'));
  }
  return (d) => d.tasks.length >= 1;
}

/** 都不在工作、也没有排着的输入，并且这一行摘要在 settleMs 里没变。 */
function settled(detail: Detail): boolean {
  const idle = detail.workerStates.every((s) => s.state === null || s.state.state !== 'working');
  return detail.router.state !== 'processing' && detail.router.pending.count === 0 && idle;
}

async function run(scenario: Scenario, outDir: string, awaySec: number, timeoutSec: number, settleSec: number) {
  mkdirSync(outDir, { recursive: true });
  const line = new Timeline(join(outDir, 'timeline.jsonl'));
  const { api, state } = await login();
  const name = `${scenario.toLowerCase()}-${Date.now().toString(36)}`;
  const repo = (await stackCmd('new-repo', name)).out.trim().split('\n').at(-1)!;
  const project = await api.addProject(repo);
  const created = await api.ok<{ summary: { id: string } }>('POST', '/api/coordinators', { projectId: project.id });
  const id = created.summary.id;
  writeFileSync(join(outDir, 'say.txt'), SAY[scenario]);
  line.add('setup', { scenario, repo, projectId: project.id, coordinatorId: id, awaySec });

  await api.ok('POST', `/api/coordinators/${id}/messages`, { text: SAY[scenario] });
  line.add('said');

  const hit = await poll(api, id, line, trigger(scenario), 240_000, 500);
  if (!hit) {
    line.add('trigger-missed');
    await collect(api, state, id, outDir, undefined, undefined);
    writeFileSync(join(outDir, 'result.json'), JSON.stringify({ scenario, id, error: 'trigger-missed' }, null, 2));
    return;
  }
  line.add('trigger', { digest: digest(hit) });

  const kill = await stackCmd('server', 'kill');
  line.add('server-kill', { startedAt: kill.startedAt, endedAt: kill.endedAt, code: kill.code, out: kill.out.trim() });
  writeFileSync(join(outDir, 'kill.txt'), kill.out + kill.err);
  const killAt = kill.endedAt;

  await sleep(awaySec * 1000);
  const start = await stackCmd('server', 'start');
  line.add('server-start', {
    startedAt: start.startedAt,
    endedAt: start.endedAt,
    code: start.code,
    out: start.out.trim(),
  });
  writeFileSync(join(outDir, 'start.txt'), start.out + start.err);

  // Server 回来后同一份 cookie 通常仍有效（密钥不变），保险起见重新登录。
  await api.login(state.username, state.password);

  // 等到都闲下来、摘要稳定 settleSec 秒；超时也收证据。
  const finish = await waitSettled(api, id, line, timeoutSec, settleSec);
  line.add('finish', { finish });

  const final = await readDetail(api, id);
  writeFileSync(
    join(outDir, 'result.json'),
    JSON.stringify(
      {
        scenario,
        coordinatorId: id,
        awaySec,
        killEndedAt: killAt,
        startStartedAt: start.startedAt,
        startEndedAt: start.endedAt,
        finish,
        tasks: final?.tasks.map((t) => ({ n: t.n, status: t.status, notes: t.notes.map((n) => n.text) })) ?? null,
        router: final?.router.state ?? null,
        workers: final?.workerStates ?? null,
      },
      null,
      2,
    ),
  );
  await collect(api, state, id, outDir, killAt, start.startedAt);
}

/** 等到都闲下来、状态摘要连续 settleSec 秒没变；超过 timeoutSec 返回 timeout。 */
async function waitSettled(api: Api, id: string, line: Timeline, timeoutSec: number, settleSec: number) {
  const deadline = Date.now() + timeoutSec * 1000;
  let lastDigest = '';
  let stableSince = Date.now();
  while (Date.now() < deadline) {
    const detail = await poll(api, id, line, () => true, 5000, 1000);
    if (detail) {
      const text = digest(detail);
      if (text !== lastDigest) stableSince = Date.now();
      lastDigest = text;
      if (settled(detail) && Date.now() - stableSince >= settleSec * 1000) return 'settled';
    }
    await sleep(2000);
  }
  return 'timeout';
}

/** 事后再对 Router 说一句（例如「Server 回来了，继续」），等到闲下来，收证据到 out。 */
async function say(id: string, text: string, outDir: string, timeoutSec: number, settleSec: number) {
  mkdirSync(outDir, { recursive: true });
  const line = new Timeline(join(outDir, 'timeline.jsonl'));
  const { api, state } = await login();
  writeFileSync(join(outDir, 'say.txt'), text);
  await api.ok('POST', `/api/coordinators/${id}/messages`, { text });
  line.add('said', { text });
  const finish = await waitSettled(api, id, line, timeoutSec, settleSec);
  line.add('finish', { finish });
  await collect(api, state, id, outDir, undefined, undefined);
}

// ---- 收证据 ----

const TS = /(?:^|"ts":"|"at":")(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z)/;

/** 把日志里 [from, 现在] 之间的行拷出来；没有时刻的行跟着上一行。 */
function sliceLog(file: string, dest: string, from: string): void {
  const kept: string[] = [];
  let inside = false;
  for (const row of readFileSync(file, 'utf8').split('\n')) {
    const m = TS.exec(row);
    if (m) inside = Date.parse(m[1]!) >= Date.parse(from);
    if (inside) kept.push(row);
  }
  writeFileSync(dest, `${kept.join('\n')}\n`);
}

async function collect(api: Api, state: StackState, id: string, outDir: string, kill?: string, start?: string) {
  mkdirSync(outDir, { recursive: true });
  const detail = await api.ok<Detail>('GET', `/api/coordinators/${id}`);
  writeFileSync(join(outDir, 'detail.json'), JSON.stringify(detail, null, 2));
  writeFileSync(join(outDir, 'thread.json'), (await benchCmd('export', id)).out);
  writeFileSync(join(outDir, 'show.json'), (await benchCmd('show', id)).out);
  for (const worker of detail.workers) {
    writeFileSync(join(outDir, `worker-${worker.name}.txt`), (await benchCmd('worker', id, worker.name)).out);
  }

  // 每条会话：Server 眼里的概况、原生记录、工具调用表。
  const db = join(state.root, 'server.sqlite');
  const sessions = new Set<string>([
    ...detail.router.sessions.map((s) => s.id),
    ...detail.workers.flatMap((w) => w.sessions.map((s) => s.id)),
  ]);
  for (const sid of sessions) {
    const inspect = (...extra: string[]) =>
      sh('mise', ['exec', '--', 'bun', 'src/cli/session-inspect.ts', sid, ...extra, '--db', db], SERVER_APP);
    const overview = await inspect();
    writeFileSync(join(outDir, `${sid}.overview.txt`), overview.out + overview.err);
    writeFileSync(join(outDir, `${sid}.items.txt`), (await inspect('items')).out);
    writeFileSync(join(outDir, `${sid}.inspect-transcript.txt`), (await inspect('transcript')).out);
    const path = /transcriptPath: (.+)/.exec(overview.out)?.[1];
    if (path && existsSync(path)) {
      copyFileSync(path, join(outDir, `${sid}.claude.jsonl`));
      const { calls, says } = analyze(readFileSync(path, 'utf8'), kill, start);
      writeFileSync(join(outDir, `${sid}.calls.json`), JSON.stringify({ calls, says }, null, 2));
      writeFileSync(join(outDir, `${sid}.calls.md`), toMarkdown(calls, says));
    }
  }

  // 日志：从 kill 前 10 秒起的切片；stack.log 整份。
  const logs = join(outDir, 'logs');
  mkdirSync(logs, { recursive: true });
  const from = kill ? new Date(Date.parse(kill) - 10_000).toISOString() : '1970-01-01T00:00:00Z';
  for (const file of readdirSync(state.logDir)) {
    if (file === 'stack.log') copyFileSync(join(state.logDir, file), join(logs, file));
    else if (/^(server.*|dsp_.*)\.log$/.test(file)) sliceLog(join(state.logDir, file), join(logs, file), from);
  }

  const sdk = JSON.parse(
    readFileSync(join(ROOT, 'apps/dispatcher/node_modules/@anthropic-ai/claude-agent-sdk/package.json'), 'utf8'),
  ) as { version: string };
  const bun = await sh('mise', ['exec', '--', 'bun', '--version'], ROOT);
  writeFileSync(
    join(outDir, 'versions.json'),
    JSON.stringify({ claude: state.claude.version, agentSdk: sdk.version, bun: bun.out.trim() }, null, 2),
  );
}

// ---- 入口 ----

async function main() {
  const [command, target, ...rest] = process.argv.slice(2);
  const { values } = argsOf(rest);
  if (command === 'run' && (target === 'W' || target === 'R') && values.out) {
    await run(target, resolve(values.out), Number(values.away), Number(values.timeout), Number(values.settle));
  } else if (command === 'say' && target && values.out && values.text) {
    await say(target, values.text, resolve(values.out), Number(values.timeout), Number(values.settle));
  } else if (command === 'collect' && target && values.out) {
    const { api, state } = await login();
    await collect(api, state, target, resolve(values.out), values.kill, values.start);
  } else {
    console.error(
      '用法：node drive.ts run <W|R> --out <目录> [--away 30] [--timeout 600] [--settle 60]\n      node drive.ts say <Coordinator ID> --text <话> --out <目录> [--timeout 600] [--settle 60]\n      node drive.ts collect <Coordinator ID> --out <目录> [--kill ISO] [--start ISO]',
    );
    process.exitCode = 2;
  }
}

await main();
