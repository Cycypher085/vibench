// Q10 (phase 4 step 1): every Server test file under `bun test`, one file per process, as-is and with the shim.
// Builds a mirror of the repository (lib/mirror.ts) per mode, then runs `bun test --timeout 10000 <file>` for each
// test file with a small pool, a wall-clock limit per file (the whole process group is killed), and a junit report
// for the per-test results. Writes <out>/<mode>/<file>.txt (console output) and appends one line per file to
// <out>/<mode>.jsonl. Already-recorded files are skipped, so an interrupted run can be resumed.
// Modes: asis (no shim), shim (lib/vitest-shim.ts), fixes (q10/fixes.ts: src/ and test/ from --commit, q10/shim.ts,
// the fixes named in --fixes, and --preload files such as q10/preload-checkpoint.ts).
// Run: bun q10/run.ts <repo> <work dir> <out dir> <asis|shim|fixes> [--jobs 2] [--limit-s 240] [--only a.test.ts,b.test.ts]
//      [--env-unset HTTPS_PROXY,...] [--tag <suffix for the jsonl/out names>]
//      [--commit HEAD] [--fixes ws,tls] [--preload <abs path>]
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { mirror, walk } from '../lib/mirror.ts';
import { FIXES, prepareFixes } from './fixes.ts';

interface FileResult {
  file: string;
  mode: string;
  exit: number | null;
  killed: boolean;
  ms: number;
  pass: number;
  fail: number;
  skip: number;
  todo: number;
  /** Errors outside a test (file-level: import failure, unhandled error between tests). */
  errors: number;
  /** "Ran N tests" from the console summary; absent when the process never got there. */
  ran: number | null;
  failed: { name: string; message: string }[];
  load: number;
}

const args = process.argv.slice(2);
const [repo, work, out, mode] = args;
if (!repo || !work || !out || !['asis', 'shim', 'fixes'].includes(mode))
  throw new Error('usage: run.ts <repo> <work dir> <out dir> <asis|shim> [--jobs N] [--limit-s S] [--only f,g]');
const option = (name: string) => {
  const at = args.indexOf(name);
  return at > 0 ? args[at + 1] : undefined;
};
const jobs = Number(option('--jobs') ?? 2);
const limitMs = Number(option('--limit-s') ?? 240) * 1000;
const only = option('--only')?.split(',');
const unset = option('--env-unset')?.split(',') ?? [];
const tag = option('--tag') ? `${mode}-${option('--tag')}` : mode;

const shim = resolve(import.meta.dirname, '../lib/vitest-shim.ts');
const dest = join(work, `mirror-${tag}`);
const preload = option('--preload');
const root =
  mode === 'fixes'
    ? prepareFixes(resolve(repo), dest, option('--commit') ?? 'HEAD', (option('--fixes')?.split(',') ?? []) as (keyof typeof FIXES)[])
    : mirror(resolve(repo), dest, 'apps/server', mode === 'shim' ? { shim } : {}).root;
const files = [...walk(join(root, 'test'))]
  .filter((f) => f.endsWith('.test.ts'))
  .map((f) => relative(root, f))
  .filter((f) => !only || only.some((o) => f.endsWith(o)))
  .sort();

const outDir = join(out, tag);
const jsonl = join(out, `${tag}.jsonl`);
mkdirSync(outDir, { recursive: true });
const done = new Set(
  existsSync(jsonl)
    ? readFileSync(jsonl, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((l) => (JSON.parse(l) as FileResult).file)
    : [],
);

const bun = process.execPath;
const env = { ...process.env };
for (const name of unset) delete env[name];

function count(text: string, label: string): number {
  const match = new RegExp(`^\\s*(\\d+) ${label}\\b`, 'm').exec(text);
  return match ? Number(match[1]) : 0;
}

const unescape = (s: string) =>
  s
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&apos;', "'")
    .replaceAll('&#10;', '\n')
    .replaceAll('&amp;', '&');

/** Failed test cases from the junit report: name (with the describe path) and the first lines of the message. */
function failures(xml: string): { name: string; message: string }[] {
  const result: { name: string; message: string }[] = [];
  const caseRe = /<testcase\b([^>]*?)(\/>|>([\s\S]*?)<\/testcase>)/g;
  for (const match of xml.matchAll(caseRe)) {
    const body = match[3] ?? '';
    const failure = /<failure\b([^>]*)>?/.exec(body);
    if (!failure) continue;
    const attr = (src: string, name: string) => unescape(new RegExp(`\\b${name}="([^"]*)"`).exec(src)?.[1] ?? '');
    const name = [attr(match[1]!, 'classname'), attr(match[1]!, 'name')].filter(Boolean).join(' > ');
    const message = (attr(failure[1]!, 'message') || attr(failure[1]!, 'type')).split('\n').slice(0, 3).join(' | ');
    result.push({ name, message: message.slice(0, 400) });
  }
  return result;
}

function loadAverage(): number {
  const text = Bun.spawnSync(['sysctl', '-n', 'vm.loadavg']).stdout.toString();
  return Number(/[\d.]+/.exec(text)?.[0] ?? 0);
}

async function runOne(file: string): Promise<FileResult> {
  const name = file.replace(/^test\//, '').replaceAll('/', '__');
  const junit = join(work, 'junit', tag, `${name}.xml`);
  mkdirSync(dirname(junit), { recursive: true });
  rmSync(junit, { force: true });
  const load = loadAverage();
  const started = performance.now();
  const child = Bun.spawn(
    [
      bun,
      'test',
      '--timeout',
      '10000',
      ...(preload ? ['--preload', preload] : []),
      '--reporter=junit',
      `--reporter-outfile=${junit}`,
      `./${file}`,
    ],
    { cwd: root, env, stdout: 'pipe', stderr: 'pipe', detached: true },
  );
  let killed = false;
  const timer = setTimeout(() => {
    killed = true;
    try {
      process.kill(-child.pid, 'SIGKILL');
    } catch {}
  }, limitMs);
  const [stdout, stderr] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  const exit = await child.exited;
  clearTimeout(timer);
  // Children the test left behind in its group (it is over; nothing else of ours is in that group).
  try {
    process.kill(-child.pid, 'SIGKILL');
  } catch {}
  const ms = Math.round(performance.now() - started);
  const text = `${stdout}\n----- stderr -----\n${stderr}`;
  writeFileSync(join(outDir, `${name}.txt`), text);
  const xml = existsSync(junit) ? readFileSync(junit, 'utf8') : '';
  const ran = /Ran (\d+) tests?/.exec(stderr + stdout);
  return {
    file,
    mode: tag,
    exit: killed ? null : exit,
    killed,
    ms,
    pass: count(stderr + stdout, 'pass'),
    fail: count(stderr + stdout, 'fail'),
    skip: count(stderr + stdout, 'skip'),
    todo: count(stderr + stdout, 'todo'),
    errors: count(stderr + stdout, 'errors?'),
    ran: ran ? Number(ran[1]) : null,
    failed: failures(xml),
    load,
  };
}

const queue = files.filter((f) => !done.has(f));
console.log(JSON.stringify({ mode: tag, root, files: files.length, todo: queue.length, jobs, limitMs, preload }));
await Promise.all(
  Array.from({ length: jobs }, async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      const result = await runOne(file);
      appendFileSync(jsonl, `${JSON.stringify(result)}\n`);
      const status = result.killed ? 'KILLED' : result.exit === 0 ? 'ok' : 'FAIL';
      console.log(`${status} ${file} ${result.pass}/${result.pass + result.fail} ${result.ms}ms load ${result.load}`);
    }
  }),
);
