// What the two runners share: the command line, a sandbox project, the MCP server process and its log.
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { DriverEvent } from '../../apps/dispatcher/src/agents/interface.ts';

const { values } = parseArgs({
  options: {
    label: { type: 'string' },
    wait: { type: 'string', default: '5' },
    mode: { type: 'string', default: 'ok' },
    /** claude: the per-server `timeout` in ms. codex: `tool_timeout_sec` in seconds. */
    timeout: { type: 'string' },
    /** claude only: MCP_TOOL_TIMEOUT in ms, as a user's own environment could have it. */
    'env-timeout': { type: 'string' },
    /** Interrupt the turn this many seconds after the server got the call. */
    'interrupt-after': { type: 'string' },
    /** The task is done only once the file is submitted, as a Worker would see it. */
    goal: { type: 'boolean' },
    /** Ask for two submissions at once: are the calls sent concurrently? */
    parallel: { type: 'boolean' },
    out: { type: 'string' },
  },
});

export const args = {
  label: values.label!,
  wait: Number(values.wait),
  mode: values.mode!,
  timeout: values.timeout === undefined ? undefined : Number(values.timeout),
  envTimeout: values['env-timeout'],
  interruptAfter: values['interrupt-after'] === undefined ? undefined : Number(values['interrupt-after']),
};
export const out = resolve(values.out!);
mkdirSync(out, { recursive: true });
export const eventLog = join(out, `${args.label}.events.jsonl`);
export const mcpLog = join(out, `${args.label}.mcp.jsonl`);

export const PARALLEL_PROMPT =
  'Submit two files with the submit_artifact tool of the coordinator MCP server: report.md titled "First" and notes.md titled "Second". The two submissions are independent: make both tool calls at once, in parallel, in a single response, without waiting for one before making the other. Do not edit the files. Then tell me what the tool returned.';

export const PROMPT = values.parallel
  ? PARALLEL_PROMPT
  : values.goal
  ? 'Submit the file report.md with the title "Wait test" using the submit_artifact tool of the coordinator MCP server. Your task is done once the file has been submitted. Do not edit the file.'
  : 'Use the submit_artifact tool of the coordinator MCP server to submit the file report.md with the title "Wait test". Then tell me what happened, quoting what the tool returned verbatim.';
export const AFTER_INTERRUPT =
  'Without calling any tool: what happened to your last tool call? Quote verbatim the result you got for it, if any.';

export const sandbox = realpathSync(mkdtempSync(join(tmpdir(), 'mcp-wait-')));
export const repo = join(sandbox, 'repo');
mkdirSync(repo);
Bun.spawnSync(['git', 'init', '-q', repo]);
writeFileSync(join(repo, 'report.md'), '# Report\n\nNothing to see.\n');
writeFileSync(join(repo, 'notes.md'), '# Notes\n\nNothing to see either.\n');

export type ServerRecord = { at: string; event: string; [key: string]: any };
export const serverRecords = (): ServerRecord[] =>
  existsSync(mcpLog)
    ? readFileSync(mcpLog, 'utf8')
        .split('\n')
        .filter(Boolean)
        .map((line) => JSON.parse(line) as ServerRecord)
    : [];

export async function startServer() {
  const probe = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response('') });
  const port = probe.port!;
  probe.stop(true);
  const child = Bun.spawn(
    ['node', join(import.meta.dirname, 'server.ts'), String(port), mcpLog, String(args.wait), args.mode],
    {
      stdout: 'ignore',
      stderr: 'inherit',
    },
  );
  await until(() => serverRecords().some((record) => record.event === 'listening'), 10, 'the MCP server');
  return {
    url: `http://127.0.0.1:${port}/mcp/crd_wait/worker?name=w-1`,
    async stop() {
      child.kill();
      await child.exited;
    },
  };
}

export async function until(done: () => boolean, seconds: number, what: string) {
  const deadline = Date.now() + seconds * 1000;
  while (!done()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await Bun.sleep(100);
  }
}

export function recorder() {
  const events: (DriverEvent & { at: string })[] = [];
  return {
    events,
    onEvent(event: DriverEvent) {
      const stamped = { at: new Date().toISOString(), ...event };
      events.push(stamped);
      appendFileSync(eventLog, `${JSON.stringify(stamped)}\n`);
    },
  };
}

/** The server's side of one run, with times in seconds from the first call. */
export function serverSummary() {
  const records = serverRecords();
  const first = records.find((record) => record.event === 'call');
  const from = first ? Date.parse(first.at) : 0;
  return records
    .filter((record) => record.event !== 'listening' && !(record.event === 'rpc' && !record.method.includes('cancel')))
    .map((record) => ({
      t: first ? (Date.parse(record.at) - from) / 1000 : undefined,
      event: record.event,
      ...(record.call && { call: record.call }),
      ...(record.event === 'call' && { rpcId: record.rpcId, arguments: record.params?.arguments }),
      ...(record.method && { method: record.method }),
      ...(record.event === 'rpc' && record.params && { params: record.params }),
    }));
}

export function report(summary: Record<string, unknown>) {
  const full = { label: args.label, ...args, server: serverSummary(), ...summary };
  writeFileSync(join(out, `${args.label}.summary.json`), `${JSON.stringify(full, null, 2)}\n`);
  console.log(JSON.stringify(full));
}
