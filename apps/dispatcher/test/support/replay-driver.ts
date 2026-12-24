// A driver for replaying a recording of packages/sessions/test/fixtures through the SessionManager (the local
// runner's parity test): FakeDriver's sessions, except that it does not report a `started` of its own (the
// recording has the real one), a send or an interrupt waits until the test lets it through (the recording's
// receipt), and the commands that reach the Agent are noted in order as FakeRunner.order() gives them. A
// recorded protocol event goes back in as the driver event it was made from (driverEventOf).
import type { AgentId, ResumeHandle, SessionImage } from '@vibench/protocol';
import type { AgentDriver, AgentSession, EventListener, OpenOptions } from '../../src/agents/interface.ts';
import { FakeAgentSession } from './fake-driver.ts';

type DriverEvent = Parameters<EventListener>[0];

/** What the test lets through: a send by its text, or the first interrupt. */
class Gate {
  private readonly waiting: { what: string; go: () => void }[] = [];

  wait(what: string): Promise<void> {
    return new Promise((go) => this.waiting.push({ what, go }));
  }

  release(what: string): void {
    const index = this.waiting.findIndex((entry) => entry.what === what);
    if (index >= 0) this.waiting.splice(index, 1)[0]!.go();
  }
}

class ReplaySession extends FakeAgentSession {
  constructor(
    options: OpenOptions & { resumeId?: string },
    onEvent: EventListener,
    index: number,
    private readonly driver: ReplayDriver,
  ) {
    super(options, onEvent, index);
  }

  override async send(text: string, images?: SessionImage[], inputId?: string): Promise<void> {
    this.driver.order.push(`send:${text}`);
    if (inputId !== undefined) this.driver.inputIds.set(text, inputId);
    await this.driver.gate.wait(`send:${text}`);
    return super.send(text, images, inputId);
  }

  override async interrupt(): Promise<void> {
    this.driver.order.push('interrupt');
    await this.driver.gate.wait('interrupt');
    return super.interrupt();
  }

  override stop(): Promise<void> {
    if (!this.stopped) this.driver.order.push('stop');
    return super.stop();
  }
}

export class ReplayDriver implements AgentDriver {
  readonly sessions: FakeAgentSession[] = [];
  readonly order: string[] = [];
  /** The inputId each text went with, as soon as it reached the Agent (before its receipt). */
  readonly inputIds = new Map<string, string>();

  constructor(
    readonly agent: AgentId,
    readonly gate = new Gate(),
  ) {}

  async inspect() {
    return { agent: this.agent, installed: true, authenticated: true, models: [] };
  }
  async version(): Promise<never> {
    throw new Error('this driver only runs sessions');
  }
  async update(): Promise<never> {
    throw new Error('this driver only runs sessions');
  }

  async create(options: OpenOptions, onEvent: EventListener): Promise<AgentSession> {
    return this.open(options, onEvent);
  }

  async resume(handle: ResumeHandle, options: OpenOptions, onEvent: EventListener): Promise<AgentSession> {
    return this.open(options, onEvent, handle.agentSessionId);
  }

  private open(options: OpenOptions, onEvent: EventListener, resumeId?: string): AgentSession {
    this.order.push('start');
    const session = new ReplaySession({ ...options, resumeId }, onEvent, this.sessions.length + 1, this);
    this.sessions.push(session);
    return session;
  }
}

/** A recorded protocol event back as what a driver reports. */
export function driverEventOf(name: string, payload: Record<string, unknown>): DriverEvent {
  switch (name) {
    case 'session.started':
      return { type: 'started', ...payload } as DriverEvent;
    case 'session.agent_session_changed':
      return { type: 'agent_session_changed', ...payload } as DriverEvent;
    case 'session.message':
      return { type: 'message', message: payload.message as { type: string } };
    case 'session.request':
      return { type: 'request', ...payload } as DriverEvent;
    case 'session.request_cancelled':
      return { type: 'request_cancelled', ...payload } as DriverEvent;
    default:
      throw new Error(`no driver event for ${name}`);
  }
}
