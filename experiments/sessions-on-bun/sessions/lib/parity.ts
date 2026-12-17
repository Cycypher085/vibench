// Q3 (E2): one recording, two ways to the package. "gateway": the package's own test rig (FakeRunner and
// FakeDevice, the stand-in for the gateway and a Dispatcher across the network). "local": the local runner
// calling the Dispatcher's SessionManager in this process, a ReplayDriver's FakeAgentSession emitting the
// recorded events. The steps are played as packages/sessions/test/support/play.ts plays them; after the
// last step the session is stopped. What each side hands the owner, its items and the commands it issued
// come back for comparison.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { CommandPayload } from '../../../../packages/protocol/src/index.ts';
import type { SessionsEvent } from '../../../../packages/sessions/src/index.ts';
import { FakeRunner } from '../../../../packages/sessions/src/testing.ts';
import { type FixtureName, loadFixture } from '../../../../packages/sessions/test/support/fixtures.ts';
import { openDb, type SqliteKind } from './db.ts';
import { DEVICE, hostOn, OWNER, type Hosted } from './host.ts';
import { LocalRunner } from './local-runner.ts';
import { EVIDENCE } from './paths.ts';
import { driverEventOf, ReplayDriver } from './replay-driver.ts';

export const FIXTURES: FixtureName[] = [
  'claude-idle',
  'claude-mid-turn',
  'claude-two-at-once',
  'claude-error',
  'claude-interrupt-tool',
  'claude-interrupt-early',
  'claude-background',
  'claude-replies',
  'codex-turns',
  'codex-interrupt',
  'codex-no-phase',
];

export type Side = 'gateway' | 'local';

export interface Outcome {
  side: Side;
  sqlite: SqliteKind;
  fixture: FixtureName;
  sessionId: string;
  taken: SessionsEvent[];
  items: unknown[];
  commands: string[];
  state: unknown;
  inputs: Record<string, unknown>;
  interrupts: string[];
  errors: string[];
  declined: unknown[];
}

export const WORK = join(EVIDENCE, 'q3', 'work');

interface Port {
  hold(): void;
  inputId(sessionId: string, text: string): string;
  receipt(sessionId: string, text: string): void;
  interruptReceipt(): void;
  emit(sessionId: string, name: string, payload: Record<string, unknown>): void;
  /** After the package's stop: what ends the process on this side. */
  ended(sessionId: string): Promise<void>;
  order(sessionId: string): string[];
}

function gatewayPort(h: Hosted, runner: FakeRunner): Port {
  const device = runner.device(DEVICE);
  device.connect(h.sessions);
  return {
    hold() {
      runner.hold('send');
      runner.hold('interrupt');
    },
    inputId: (sessionId, text) => runner.inputId(sessionId, text),
    receipt(_sessionId, text) {
      runner
        .pending('send')
        .find((command) => (command.payload as CommandPayload<'session.send'>).text === text)
        ?.resolve();
    },
    interruptReceipt() {
      runner.pending('interrupt')[0]?.resolve();
    },
    emit(sessionId, name, payload) {
      device.emit(sessionId, { name: name as never, payload });
    },
    async ended(sessionId) {
      device.emit(sessionId, { name: 'session.ended', payload: { reason: 'stopped', exitCode: 0 } });
    },
    order: (sessionId) => runner.order(sessionId),
  };
}

function localPort(runner: LocalRunner, drivers: ReplayDriver[]): Port {
  let emitted = 0;
  const sessionOf = (agentIndex: number) => drivers.flatMap((driver) => driver.sessions)[agentIndex];
  return {
    hold() {
      runner.hold('send');
      runner.hold('interrupt');
    },
    inputId: (sessionId, text) => runner.inputId(sessionId, text),
    receipt(sessionId, text) {
      runner
        .pending('send')
        .find(
          (command) =>
            command.target === sessionId && (command.payload as CommandPayload<'session.send'>).text === text,
        )
        ?.release?.();
    },
    interruptReceipt() {
      runner.pending('interrupt')[0]?.release?.();
    },
    emit(_sessionId, name, payload) {
      // Q3_BREAK=n drops the n-th event on this side: proves the comparison sees a difference.
      emitted += 1;
      if (Number(process.env.Q3_BREAK) === emitted) return;
      const agent = sessionOf(0)!;
      agent.emit(driverEventOf(name, payload));
    },
    async ended() {
      // FakeAgentSession.stop exits after a 1 ms timer; the manager reports session.ended itself.
      await new Promise((resolve) => setTimeout(resolve, 20));
    },
    order: (sessionId) => runner.order(sessionId),
  };
}

export async function playSide(side: Side, sqlite: SqliteKind, name: FixtureName): Promise<Outcome> {
  mkdirSync(WORK, { recursive: true });
  const fixture = loadFixture(name);
  const opened = await openDb(sqlite);
  let port: Port;
  let h: Hosted;
  if (side === 'gateway') {
    const runner = new FakeRunner();
    h = hostOn(opened, runner);
    port = gatewayPort(h, runner);
  } else {
    const drivers = [new ReplayDriver('claude'), new ReplayDriver('codex')];
    const runner = new LocalRunner(DEVICE, drivers);
    h = hostOn(opened, runner);
    h.sessions.recoverAfterRestart();
    runner.attach(h.sessions);
    port = localPort(runner, drivers);
  }
  const sessionId = opened.db.transaction((tx) =>
    h.sessions.open(tx, { owner: OWNER, deviceId: DEVICE, cwd: WORK, agent: fixture.agent, observeGit: false }),
  );
  await h.settle();
  port.hold();
  const inputs: Record<string, number> = {};
  const swaps = new Map<string, string>();
  const interrupts: string[] = [];
  for (const step of fixture.steps) {
    if ('send' in step) {
      inputs[step.send] = opened.db.transaction((tx) => h.sessions.send(tx, sessionId, step.text));
      await h.settle();
      const ours = h.sessions.item(sessionId, inputs[step.send]!) as { text: string };
      if (step.inputId) swaps.set(step.inputId, port.inputId(sessionId, ours.text));
    } else if ('receipt' in step) {
      port.receipt(sessionId, (h.sessions.item(sessionId, inputs[step.receipt]!) as { text: string }).text);
    } else if ('interrupt' in step) {
      interrupts.push(opened.db.transaction((tx) => h.sessions.interrupt(tx, sessionId)));
    } else if ('interruptReceipt' in step) {
      port.interruptReceipt();
    } else {
      let payload = JSON.stringify(step.event.payload);
      for (const [recorded, mine] of swaps) payload = payload.replaceAll(recorded, mine);
      port.emit(sessionId, step.event.name, JSON.parse(payload) as Record<string, unknown>);
    }
    await h.settle();
  }
  await h.tick(5_000);
  await h.tick(5_000);
  opened.db.transaction((tx) => h.sessions.stop(tx, sessionId));
  await h.settle();
  await port.ended(sessionId);
  await h.settle();
  await h.tick(1_000);
  const outcome: Outcome = {
    side,
    sqlite,
    fixture: name,
    sessionId,
    taken: h.taken,
    items: h.sessions.items(sessionId, { limit: 10_000, detail: true }).items,
    commands: port.order(sessionId),
    state: h.sessions.get(sessionId),
    inputs: Object.fromEntries(Object.entries(inputs).map(([label, id]) => [label, h.sessions.input(sessionId, id)])),
    interrupts,
    errors: h.errors,
    declined: h.declined,
  };
  h.sessions.close();
  opened.close();
  return outcome;
}

/** Field paths whose values differ, with both values; deep, arrays by index. */
export function diff(a: unknown, b: unknown, path = '', out: { path: string; a: unknown; b: unknown }[] = []) {
  if (Object.is(a, b)) return out;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') {
    out.push({ path: path || '.', a, b });
    return out;
  }
  if (Array.isArray(a) !== Array.isArray(b)) {
    out.push({ path, a, b });
    return out;
  }
  const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)]);
  for (const key of keys)
    diff((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], `${path}/${key}`, out);
  return out;
}
