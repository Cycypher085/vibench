// mise exec -- bun scripts/codex-start-bench.ts [--runs=5] [--cold] [--against=<apps/dispatcher of another checkout>]
// How long a real app-server takes to open a thread and to answer an inspection, with the user's own Codex home and
// login. Opens ephemeral threads and sends no turn: no quota, nothing saved. With --against the two drivers take turns,
// so that both see the same machine and network. Codex keeps the model directory for a few minutes, and answers it at
// once then; --cold gives every run a temporary Codex home without it, the login and config linked from the user's.
import { existsSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import type { AgentInspection, JsonObject } from '@vibench/protocol';
import { StdioTransport, type TransportFactory } from '../src/agents/codex/transport.ts';
import type { OpenOptions } from '../src/agents/interface.ts';

type Driver = InstanceType<typeof import('../src/agents/codex/driver.ts').CodexDriver>;
type Step = 'open' | 'inspect';

const { values } = parseArgs({
  options: { runs: { type: 'string', default: '5' }, cold: { type: 'boolean' }, against: { type: 'string' } },
});
const runs = Number(values.runs);
const here = resolve(import.meta.dirname, '..');
const path = Bun.which('codex');
if (!path) throw new Error('codex was not found on PATH');

/** When each request was answered, in ms since the run began. */
let marks: string[] = [];
let began = 0;
const ms = () => Math.round(performance.now() - began);

class EphemeralTransport extends StdioTransport {
  override async request(method: string, params: JsonObject, signal?: AbortSignal): Promise<unknown> {
    const sent = ms();
    const result = await super.request(
      method,
      method === 'thread/start' ? { ...params, ephemeral: true } : params,
      signal,
    );
    marks.push(`${method} ${sent}→${ms()}`);
    return result;
  }
}
/** The Codex home of this run; undefined: the user's. */
let codexHome: string | undefined;
const factory: TransportFactory = (command, handlers, env, config) =>
  new EphemeralTransport(
    command,
    handlers,
    { ...env, ...(codexHome && { CODEX_HOME: codexHome }) },
    undefined,
    undefined,
    config,
  );

function coldHome(): string {
  const users = process.env.CODEX_HOME ?? join(homedir(), '.codex');
  const home = mkdtempSync(join(tmpdir(), 'vibench-codex-bench-'));
  for (const name of ['auth.json', 'config.toml'])
    if (existsSync(join(users, name))) symlinkSync(join(users, name), join(home, name));
  return home;
}

async function driverOf(checkout: string): Promise<Driver> {
  const { CodexDriver } = await import(`${checkout}/src/agents/codex/driver.ts`);
  return new CodexDriver(() => path, factory);
}

const drivers = new Map<string, Driver>();
if (values.against) drivers.set('against', await driverOf(resolve(values.against)));
drivers.set('this', await driverOf(here));

/** Only to choose a model, so a run that fails on the network is tried again. */
async function modelDirectory(attempts = 3): Promise<AgentInspection> {
  const driver = drivers.get('this')!;
  const answer = await driver.inspect(AbortSignal.timeout(25_000)).catch((error: unknown) => {
    if (attempts <= 1) throw error;
    return undefined;
  });
  return answer ?? modelDirectory(attempts - 1);
}

const directory = await modelDirectory();
if (!directory.authenticated) throw new Error('codex is not logged in');
const model = directory.models.find((entry) => entry.isDefault) ?? directory.models[0]!;
// What a Coordinator's Worker asks for: a model, an effort, and only its own MCP servers.
const options: OpenOptions = {
  cwd: here,
  permissions: 'full',
  planMode: false,
  model: model.id,
  effort: model.efforts[0],
  mcpStrict: true,
};

async function open(driver: Driver): Promise<void> {
  const session = await driver.create({ ...options, signal: AbortSignal.timeout(25_000) }, () => {});
  marks.push(`ready ${ms()}`);
  await session.stop();
}

async function inspect(driver: Driver): Promise<void> {
  const answer = await driver.inspect(AbortSignal.timeout(25_000));
  marks.push(`answered ${ms()} (${answer.models.length} models)`);
}

const times = new Map<string, number[]>();
async function measure(step: Step, name: string, driver: Driver): Promise<void> {
  marks = [];
  if (values.cold) codexHome = coldHome();
  began = performance.now();
  // Codex fetches the workspace routing over the network: on a bad one a run fails, and the others still count.
  const failure = await (step === 'open' ? open(driver) : inspect(driver)).then(
    () => undefined,
    (error: unknown) => `failed ${ms()}: ${error}`,
  );
  if (failure) marks.push(failure);
  else times.set(`${step} ${name}`, [...(times.get(`${step} ${name}`) ?? []), Number(marks.at(-1)!.split(' ')[1])]);
  console.log(`${step.padEnd(8)}${name.padEnd(9)}${marks.join(' | ')}`);
  // The process of an answered inspection may still be ending: it is not to slow down the next run.
  await driver.close?.();
  if (codexHome) rmSync(codexHome, { recursive: true, force: true });
}

console.log(`${path}, model ${options.model}, effort ${options.effort}, ${runs} runs each`);
for (let run = 0; run < runs; run++)
  // Who goes first changes with every run.
  for (const step of ['open', 'inspect'] as const)
    for (const [name, driver] of run % 2 ? [...drivers].reverse() : drivers) await measure(step, name, driver);
for (const [name, all] of times) {
  const sorted = all.toSorted((a, b) => a - b);
  console.log(`${name.padEnd(17)}median ${sorted[Math.floor(sorted.length / 2)]} ms, each ${all.join(' ')}`);
}
