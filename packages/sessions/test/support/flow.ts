import type { LocalCommandPayload } from '../../src/runner.ts';
import type { OpenOptions, SessionsEvent } from '../../src/index.ts';
import { claude, type ClaudeTurn } from '../../src/testing.ts';
import { DEVICE, openSession, sendInput, type Rig } from './host.ts';

// Steps the recovery tests share: a session that runs, a turn of it, the start commands that went out.

/** Opens a session (no git) and lets it start. */
export async function running(
  r: Rig,
  options: Partial<OpenOptions> = {},
  agentSessionId = 'claude-session',
): Promise<string> {
  const id = openSession(r, { observeGit: false, ...options });
  await r.settle();
  r.runner.device(options.deviceId ?? DEVICE).emit(id, claude.started({ agentSessionId }));
  await r.settle();
  return id;
}

/** Sends an input and plays a whole turn that handles it. */
export async function turn(r: Rig, id: string, text: string, rest: ClaudeTurn = {}, device = DEVICE): Promise<string> {
  const input = sendInput(r, id, text);
  await r.settle();
  r.runner
    .device(device)
    .emitAll(id, claude.turn({ inputs: [r.runner.inputId(id, text)], reply: `${text} done`, ...rest }));
  await r.settle();
  return input;
}

/** Sends an input and plays its start of a turn: taken, the agent at work. */
export async function working(r: Rig, id: string, text: string, device = DEVICE): Promise<string> {
  const input = sendInput(r, id, text);
  await r.settle();
  r.runner.device(device).emitAll(id, [...claude.taken(r.runner.inputId(id, text), text), claude.text('on it')]);
  await r.settle();
  return input;
}

/** The start commands that went out for the session, in order. */
export function starts(r: Rig, id: string): LocalCommandPayload<'session.start'>[] {
  return r.runner.of('start', id).map((command) => command.payload as LocalCommandPayload<'session.start'>);
}

/** The texts sent to the session, in order. */
export function sent(r: Rig, id: string): string[] {
  return r.runner.of('send', id).map((command) => (command.payload as LocalCommandPayload<'session.send'>).text);
}

export function eventsOf<Kind extends SessionsEvent['kind']>(
  r: Rig,
  kind: Kind,
): Extract<SessionsEvent, { kind: Kind }>[] {
  return r.taken.filter((event): event is Extract<SessionsEvent, { kind: Kind }> => event.kind === kind);
}

/** Stops the session in its own transaction. */
export function stopSession(r: Rig, id: string): void {
  r.db.transaction((tx) => r.sessions.stop(tx, id));
}
