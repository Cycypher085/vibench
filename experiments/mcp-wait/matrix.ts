// Runs the scenarios, three at a time (they spend their time waiting). One process per run.
//
//   cd experiments/mcp-wait && mise exec -- bun run matrix.ts <out dir> [label prefix…]
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

type Run = [script: 'claude' | 'codex', name: string, times: number, options: string];

const MATRIX: Run[] = [
  ['claude', 'c-005', 2, '--wait 5'],
  ['claude', 'c-030', 3, '--wait 30'],
  ['claude', 'c-060', 2, '--wait 60'],
  ['claude', 'c-090', 3, '--wait 90'],
  ['claude', 'c-030-timeout10', 2, '--wait 30 --timeout 10000'],
  ['claude', 'c-090-timeout120', 2, '--wait 90 --timeout 120000'],
  ['claude', 'c-030-env10', 1, '--wait 30 --env-timeout 10000'],
  ['claude', 'c-030-env10-timeout60', 1, '--wait 30 --env-timeout 10000 --timeout 60000'],
  ['claude', 'c-150-timeout200', 1, '--wait 150 --timeout 200000'],
  ['claude', 'c-err030', 3, '--wait 30 --mode error'],
  ['claude', 'c-drop005', 2, '--wait 5 --mode drop'],
  ['claude', 'c-interrupt', 2, '--wait 30 --interrupt-after 5'],
  ['codex', 'x-005', 2, '--wait 5'],
  ['codex', 'x-030', 3, '--wait 30'],
  ['codex', 'x-060', 2, '--wait 60'],
  ['codex', 'x-090', 1, '--wait 90'],
  ['codex', 'x-150', 2, '--wait 150'],
  ['codex', 'x-330', 2, '--wait 330'],
  ['codex', 'x-030-timeout10', 2, '--wait 30 --timeout 10'],
  ['codex', 'x-330-timeout400', 1, '--wait 330 --timeout 400'],
  ['codex', 'x-err030', 3, '--wait 30 --mode error'],
  ['codex', 'x-drop005', 2, '--wait 5 --mode drop'],
  ['codex', 'x-interrupt', 2, '--wait 30 --interrupt-after 5'],
  // The task is to get the file submitted: does the model call again by itself?
  ['claude', 'c-goal-timeout60', 3, '--wait 90 --goal'],
  ['claude', 'c-goal-err030', 3, '--wait 30 --mode error --goal'],
  ['codex', 'x-goal-timeout10', 3, '--wait 30 --timeout 10 --goal'],
  ['codex', 'x-goal-err030', 3, '--wait 30 --mode error --goal'],
  // Two submissions asked for at once: does the second call reach the server before the first is answered?
  ['claude', 'c-parallel', 3, '--wait 20 --parallel'],
  ['codex', 'x-parallel', 3, '--wait 20 --parallel'],
];

const [outArg, ...prefixes] = process.argv.slice(2);
const out = resolve(outArg!);
mkdirSync(out, { recursive: true });

const queue = MATRIX.flatMap(([script, name, times, options]) =>
  Array.from({ length: times }, (_, i) => ({ script, label: `${name}-${i + 1}`, options: options.split(' ') })),
).filter(
  (run) =>
    (!prefixes.length || prefixes.some((prefix) => run.label.startsWith(prefix))) &&
    !existsSync(join(out, `${run.label}.summary.json`)),
);

async function worker() {
  for (let run = queue.shift(); run; run = queue.shift()) {
    const began = Date.now();
    const child = Bun.spawn(
      [
        process.execPath,
        'run',
        join(import.meta.dirname, `${run.script}.ts`),
        '--label',
        run.label,
        '--out',
        out,
        ...run.options,
      ],
      { stdout: 'pipe', stderr: 'pipe', timeout: 1_500_000 },
    );
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    if (code !== 0) writeFileSync(join(out, `${run.label}.failed.txt`), `${stdout}\n${stderr}`);
    console.log(`${run.label} exit=${code} ${Math.round((Date.now() - began) / 1000)}s (${queue.length} queued)`);
  }
}

await Promise.all([worker(), worker(), worker()]);
