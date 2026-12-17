// A driver for replaying a recording through the SessionManager. It is the Dispatcher tests' FakeDriver
// (apps/dispatcher/test/support/fake-driver.ts) with two changes the replay needs: it is claude or codex,
// and it does not emit its own `started` (the recording has the real one). The sessions are the tests'
// FakeAgentSession, driven with emit() from the recording's protocol events turned back into driver events.
import type { AgentId, ResumeHandle } from '../../../../packages/protocol/src/index.ts';
import type {
  AgentDriver,
  AgentSession,
  EventListener,
  OpenOptions,
} from '../../../../apps/dispatcher/src/agents/interface.ts';
import { FakeAgentSession } from '../../../../apps/dispatcher/test/support/fake-driver.ts';

export class ReplayDriver implements AgentDriver {
  readonly sessions: FakeAgentSession[] = [];
  readonly agent: AgentId;

  constructor(agent: AgentId) {
    this.agent = agent;
  }

  async inspect() {
    return { agent: this.agent, installed: true, authenticated: true, models: [] };
  }

  async create(options: OpenOptions, onEvent: EventListener): Promise<AgentSession> {
    return this.open(options, onEvent);
  }

  async resume(handle: ResumeHandle, options: OpenOptions, onEvent: EventListener): Promise<AgentSession> {
    return this.open(options, onEvent, handle.agentSessionId);
  }

  private open(options: OpenOptions, onEvent: EventListener, resumeId?: string): AgentSession {
    const session = new FakeAgentSession({ ...options, resumeId }, onEvent, this.sessions.length + 1);
    this.sessions.push(session);
    return session;
  }

  get last(): FakeAgentSession {
    const session = this.sessions.at(-1);
    if (!session) throw new Error('no session was started');
    return session;
  }
}

/** A recorded protocol event back as what a driver reports. */
export function driverEventOf(name: string, payload: Record<string, unknown>): Parameters<EventListener>[0] {
  switch (name) {
    case 'session.started':
      return { type: 'started', ...(payload as object) } as Parameters<EventListener>[0];
    case 'session.agent_session_changed':
      return { type: 'agent_session_changed', ...(payload as object) } as Parameters<EventListener>[0];
    case 'session.message':
      return { type: 'message', message: payload.message as { type: string } };
    case 'session.request':
      return { type: 'request', ...(payload as object) } as Parameters<EventListener>[0];
    case 'session.request_cancelled':
      return { type: 'request_cancelled', ...(payload as object) } as Parameters<EventListener>[0];
    default:
      throw new Error(`no driver event for ${name}`);
  }
}
