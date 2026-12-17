// A stand-in for agy that runs as a real process: `--version`, `models` and `acp` as the guide describes them
// (kb/notes/2026-11-19-agy-integration-guide.md). What a prompt does is in its text, as JSON (Step[]); any
// other text is answered with itself. Everything it was started with and every frame it got goes to a file.
//
// Run by the program agyProgram() writes: bun fake-agy.ts <dir> <agy's own arguments>
import { appendFileSync, chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** What happens on a prompt, in order. Without a `return`, `error` or `exit` it stays open until it is cancelled or another comes. */
export type Step =
  | { say: string; id?: string }
  | { update: Record<string, unknown> }
  | { line: string }
  | { ask: { method: string; params: Record<string, unknown> } }
  | { return: string; usage?: Record<string, unknown> }
  | { error: { code: number; message: string } }
  | { exit: number };

export interface FakeAgyScript {
  signedOut?: boolean;
  /** stdout of `agy models`. */
  models?: string;
  modelsExit?: number;
  /** modelId list of a session, the current one first. */
  available?: string[];
  current?: string;
  /** How many session/new or session/resume answers leave `models` out. */
  withoutModels?: number;
  /** How long a cancelled prompt takes to return. */
  cancelMs?: number;
  /** How long it stores the conversation after its stdin closed, before it exits. */
  storeMs?: number;
  /** Session ids that can be resumed. */
  known?: string[];
}

export interface Started {
  args: string[];
  cwd: string;
  env: Record<string, string | undefined>;
}

const MODELS = `Fetching available models...
gemini-4-neon-high\tGemini 4 Neon (High)
gemini-4-neon-xhigh\tGemini 4 Neon (XHigh)
gemini-4-neon-medium\tGemini 4 Neon (Medium)
gemini-4-neon-low\tGemini 4 Neon (Low)
gemini-4-carbon-medium\tGemini 4 Carbon (Medium)
gemini-4-carbon-high\tGemini 4 Carbon (High)
gemini-4-carbon-low\tGemini 4 Carbon (Low)
gemini-pro-orchestrator-neon\tOrchestrator (Neon)
claude-opus-5-5-medium\tClaude Opus 5.5 (Medium)
`;
const AVAILABLE = MODELS.split('\n').flatMap((line) => line.split('\t').slice(0, -1));
/** The environment a test reads back, and no other variable. */
const REPORTED_ENV =
  /^(?:(?:HTTP|HTTPS|ALL|NO)_PROXY|GEMINI_.*|GOOGLE_.*|AGY_.*|BROWSER|VIBENCH_SESSION|VIBENCH_DISPATCHER_TOKEN)$/i;

/** Writes the program into dir (the same file each time: a new executable costs a scan) and returns its path. */
export function agyProgram(dir: string, script: FakeAgyScript = {}): string {
  const path = join(dir, 'agy');
  if (!existsSync(path)) {
    writeFileSync(path, `#!/bin/sh\nexec '${process.execPath}' '${import.meta.path}' '${dir}' "$@"\n`);
    chmodSync(path, 0o755);
  }
  writeFileSync(join(dir, 'script.json'), JSON.stringify(script));
  writeFileSync(join(dir, 'started.jsonl'), '');
  writeFileSync(join(dir, 'frames.jsonl'), '');
  return path;
}

const linesOf = (path: string) => readFileSync(path, 'utf8').split('\n').filter(Boolean);
export const startedOf = (dir: string) =>
  linesOf(join(dir, 'started.jsonl')).map((line) => JSON.parse(line) as Started);
/** The frames it got, and its own answers to prompts as {returned: id}, in the order of both. */
export const framesOf = (dir: string) =>
  linesOf(join(dir, 'frames.jsonl')).map((line) => JSON.parse(line) as Record<string, any>);

if (import.meta.main) await main(process.argv[2]!, process.argv.slice(3));

async function main(dir: string, args: string[]): Promise<void> {
  const script = JSON.parse(readFileSync(join(dir, 'script.json'), 'utf8')) as FakeAgyScript;
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => REPORTED_ENV.test(name)));
  appendFileSync(join(dir, 'started.jsonl'), `${JSON.stringify({ args, cwd: process.cwd(), env })}\n`);
  if (args[0] === '--version') return void process.stdout.write('1.5.32\n');
  if (args[0] === 'models') {
    if (script.signedOut || script.modelsExit) {
      process.stderr.write('Error: whatever it says\n');
      process.exit(script.modelsExit ?? 1);
    }
    return void process.stdout.write(script.models ?? MODELS);
  }
  await acp(dir, script);
}

async function acp(dir: string, script: FakeAgyScript): Promise<void> {
  const log = (entry: unknown) => appendFileSync(join(dir, 'frames.jsonl'), `${JSON.stringify(entry)}\n`);
  const out = (frame: Record<string, unknown>) =>
    process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...frame })}\n`);
  const available = script.available ?? AVAILABLE;
  let withoutModels = script.withoutModels ?? 0;
  let sessionId = '';
  let asked = 0;
  const open = new Set<number>();
  const answer = (id: number, body: Record<string, unknown>) => {
    if (!open.delete(id)) return;
    log({ returned: id, ...body });
    out({ id, ...body });
  };
  const update = (value: Record<string, unknown>) =>
    out({ method: 'session/update', params: { sessionId, update: value } });

  const opened = (id: number) => {
    const models = withoutModels-- > 0 ? {} : { models: modelsOf(available, script.current) };
    out({ id, result: { sessionId, ...models, modes: { currentModeId: 'default', availableModes: [] } } });
    update({ sessionUpdate: 'available_commands_update', availableCommands: [] });
    update({ sessionUpdate: 'usage_update', used: 0, size: 1048576 });
  };

  const run = (id: number, steps: Step[]) => {
    for (const step of steps) {
      if ('say' in step)
        update({
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: step.say },
          ...(step.id && { messageId: step.id }),
        });
      else if ('update' in step) update(step.update);
      else if ('line' in step) process.stdout.write(`${step.line}\n`);
      else if ('ask' in step)
        out({ id: String(++asked), method: step.ask.method, params: { sessionId, ...step.ask.params } });
      else if ('return' in step)
        answer(id, { result: { stopReason: step.return, ...(step.usage && { usage: step.usage }) } });
      else if ('error' in step) answer(id, { error: step.error });
      else process.exit(step.exit);
    }
  };

  const handle = (frame: Record<string, any>) => {
    log(frame);
    const { id, method, params } = frame;
    if (method === undefined) return;
    switch (method) {
      case 'initialize':
        return out({ id, result: { protocolVersion: 1, agentInfo: { name: 'fake', version: '1.5.32' } } });
      case 'session/new':
        if (script.signedOut) return out({ id, error: { code: -32000, message: 'Authentication required' } });
        sessionId = `fake-${process.pid}`;
        return opened(id);
      case 'session/resume':
        if (!script.known?.includes(params.sessionId))
          return out({ id, error: { code: -32603, message: `Failed to read session ${params.sessionId}; retry` } });
        sessionId = params.sessionId;
        return opened(id);
      case 'session/set_model':
        if (!available.includes(params.modelId))
          return out({ id, error: { code: -32602, message: `Unknown model ID: ${params.modelId}` } });
        return out({ id, result: {} });
      case 'session/set_mode':
        return out({ id, result: {} });
      case 'session/cancel': {
        // A prompt that comes before these return is cancelled too.
        const end = () => {
          for (const prompt of [...open]) answer(prompt, { result: { stopReason: 'cancelled' } });
        };
        return void setTimeout(end, script.cancelMs ?? 5);
      }
      case 'session/prompt': {
        const before = [...open];
        open.add(id);
        // The one running returns at once when another input joins its turn.
        for (const prompt of before) answer(prompt, { result: { stopReason: 'end_turn' } });
        return run(id, stepsOf(params.prompt[0].text));
      }
      default:
        out({ id, error: { code: -32601, message: 'Method not found' } });
    }
  };

  let rest = '';
  for await (const chunk of process.stdin) {
    rest += chunk;
    const lines = rest.split('\n');
    rest = lines.pop()!;
    for (const line of lines) handle(JSON.parse(line));
  }
  // Its stdin closed while a command ran: agy returns the prompt as if the turn had ended, then exits.
  for (const prompt of [...open]) answer(prompt, { result: { stopReason: 'end_turn' } });
  if (script.storeMs) await Bun.sleep(script.storeMs);
  process.exit(0);
}

function stepsOf(text: string): Step[] {
  if (text.startsWith('[')) return JSON.parse(text) as Step[];
  return [{ say: text, id: 'step-1' }, { return: 'end_turn' }];
}

function modelsOf(available: string[], current = available[0]) {
  return { availableModels: available.map((modelId) => ({ modelId, name: modelId })), currentModelId: current };
}
