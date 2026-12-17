// A local world for Q4's scenarios: the package on bun:sqlite, the local runner, replay drivers. Natives
// (the package's testing helpers' claude.* / codex.*) are emitted by the session's latest FakeAgentSession.
import type { AgentId } from '../../../../packages/protocol/src/index.ts';
import type { SessionsHost } from '../../../../packages/sessions/src/index.ts';
import type { NativeEvent } from '../../../../packages/sessions/src/testing.ts';
import { openDb, type OpenedDb } from './db.ts';
import { DEVICE, hostOn, OWNER, type Hosted } from './host.ts';
import { LocalRunner } from './local-runner.ts';
import { driverEventOf, ReplayDriver } from './replay-driver.ts';

export interface World {
  h: Hosted;
  runner: LocalRunner;
  drivers: Record<AgentId, ReplayDriver>;
  open(options?: { agent?: AgentId; cwd?: string; observeGit?: boolean; autoInput?: unknown }): string;
  send(sessionId: string, text: string): number;
  /** The latest process of this agent emits these natives (a driver event each). */
  emit(agent: AgentId, ...natives: NativeEvent[]): void;
  inputId(sessionId: string, text: string): string;
  /** Lets timers of a few ms (FakeAgentSession.stop) and the package's microtasks run. */
  wait(ms?: number): Promise<void>;
  /** The whole process dies (no ended from anyone) and a new one comes up on the same database. */
  restart(): Promise<World>;
}

export async function localWorld(
  cwd: string,
  overrides: Partial<SessionsHost> = {},
  db?: OpenedDb,
  dbPath = ':memory:',
): Promise<World> {
  const opened = db ?? (await openDb('bun', dbPath));
  const drivers = { claude: new ReplayDriver('claude'), codex: new ReplayDriver('codex') };
  const runner = new LocalRunner(DEVICE, [drivers.claude, drivers.codex]);
  const h = hostOn(opened, runner, overrides);
  h.sessions.recoverAfterRestart();
  runner.attach(h.sessions);
  const world: World = {
    h,
    runner,
    drivers,
    open(options = {}) {
      return opened.db.transaction((tx) =>
        h.sessions.open(tx, {
          owner: OWNER,
          deviceId: DEVICE,
          cwd: options.cwd ?? cwd,
          agent: options.agent ?? 'claude',
          observeGit: options.observeGit ?? false,
          ...(options.autoInput ? { autoInput: options.autoInput as never } : {}),
        }),
      );
    },
    send: (sessionId, text) => opened.db.transaction((tx) => h.sessions.send(tx, sessionId, text)),
    emit(agent, ...natives) {
      for (const native of natives) {
        const session = drivers[agent].last;
        if (native.name === 'session.ended') {
          const { exitCode, error } = native.payload as { exitCode?: number; error?: { message: string } };
          session.exit(exitCode ?? 0, error);
        } else session.emit(driverEventOf(native.name, native.payload));
      }
    },
    inputId: (sessionId, text) => runner.inputId(sessionId, text),
    async wait(ms = 20) {
      await h.settle();
      await new Promise((resolve) => setTimeout(resolve, ms));
      await h.settle();
    },
    async restart() {
      h.sessions.close();
      return localWorld(cwd, overrides, opened);
    },
  };
  return world;
}
