// Host-side session sync for the compiled Dispatcher's real-Claude probes.
import { randomUUID } from 'node:crypto';
import { type CommandPayload, type DispatcherMessage, type Result, type Welcome } from '@vibench/protocol';
import { type ItemData, type RequestData, type SessionsEvent } from '@vibench/sessions';
import { FakeServer } from '../test/support/fake-server.ts';
import { fixture } from '../test/support/fixtures.ts';

type Row = { id: number; inputUuid?: string; data: ItemData };
type Snapshot = {
  seq: number;
  eventId: number;
  session: Record<string, unknown>;
  items: Map<number, Row>;
  pending: Map<number, Row>;
};
type WireEvent = Extract<DispatcherMessage, { kind: 'sessions.event' }>;
type Launch = NonNullable<CommandPayload<'sessions.open'>['options']['launch']>;

export class RealSessions {
  readonly server = FakeServer.start({ silent: true });
  readonly events: WireEvent[] = [];
  withholdReplica?: (frame: Extract<DispatcherMessage, { kind: 'sessions.replica' }>) => boolean;
  synced = 0;
  private readonly snapshots = new Map<string, Snapshot>();
  private readonly timer: ReturnType<typeof setInterval>;
  private index = 0;
  private error: unknown;

  constructor(
    private readonly mcpUrl?: string,
    private readonly onEvent?: (event: WireEvent) => void,
  ) {
    this.timer = setInterval(() => {
      try {
        while (this.index < this.server.messages.length) this.receive(this.server.messages[this.index++]!);
      } catch (error) {
        this.error = error;
        clearInterval(this.timer);
      }
    }, 5);
  }

  private receive(frame: DispatcherMessage): void {
    if (frame.kind === 'hello') {
      for (const row of this.snapshots.values()) row.pending.clear();
      const welcome = fixture('welcome') as Welcome;
      this.server.send({
        ...welcome,
        serverTime: new Date().toISOString(),
        sync: [...this.snapshots].map(([sessionId, row]) => ({
          sessionId,
          known: true,
          replicaSeq: row.seq,
          seenSeq: row.seq,
          eventId: row.eventId,
        })),
        sessionsConfig: {
          ...welcome.sessionsConfig,
          serverUrl: this.mcpUrl ?? this.server.url,
          idleTimeoutMs: 0,
          autoResume: false,
        },
      });
    }
    if (frame.kind === 'sessions.synced') {
      if (frame.missing.length > 0) throw new Error(`sessions missing: ${frame.missing.join(', ')}`);
      this.synced += 1;
    }
    if (frame.kind === 'sessions.replica') {
      const row = this.snapshot(frame.sessionId);
      if (this.withholdReplica?.(frame)) return;
      if (!frame.full && frame.base !== row.seq) throw new Error(`replica base ${frame.base}, expected ${row.seq}`);
      if (frame.full && frame.after === 0) row.pending.clear();
      for (const item of frame.items) row.pending.set(item.id, item as Row);
      if (!frame.last) return;
      if (frame.full) row.items.clear();
      for (const [id, item] of row.pending) row.items.set(id, item);
      row.pending.clear();
      row.seq = frame.seq;
      row.session = frame.session;
      if (frame.eventId !== undefined) row.eventId = frame.eventId;
      if (this.server.connected)
        this.server.send({ kind: 'sessions.replica.ack', sessionId: frame.sessionId, seq: frame.seq });
    }
    if (frame.kind === 'sessions.event') {
      const row = this.snapshot(frame.sessionId);
      if (frame.replicaSeq > row.seq) return;
      if (!this.events.some((event) => event.uid === frame.uid)) {
        this.events.push(frame);
        this.onEvent?.(frame);
      }
      row.eventId = Math.max(row.eventId, frame.id);
      if (this.server.connected)
        this.server.send({ kind: 'sessions.event.ack', sessionId: frame.sessionId, id: frame.id });
    }
  }

  private snapshot(id: string): Snapshot {
    const row = this.snapshots.get(id);
    if (!row) throw new Error(`unknown probe session ${id}`);
    return row;
  }

  items(id: string): Row[] {
    return [...this.snapshot(id).items.values()];
  }

  state(id: string): Record<string, unknown> {
    return this.snapshot(id).session;
  }

  wait<T>(check: () => T | undefined | false, label: string, timeoutMs = 240_000): Promise<T> {
    return this.server.waitFor(
      () => {
        if (this.error !== undefined) throw this.error;
        return check();
      },
      label,
      timeoutMs,
    );
  }

  async open(
    id: string,
    cwd: string,
    model: string,
    launch: Launch = {},
    credential = `${id}.${randomUUID()}`,
  ): Promise<void> {
    this.snapshots.set(id, { seq: 0, eventId: 0, session: {}, items: new Map(), pending: new Map() });
    const deviceId = this.server.hellos.at(-1)!.dispatcher.id;
    await this.command('sessions.open', {
      sessionId: id,
      credential,
      options: { owner: 'probe', deviceId, cwd, agent: 'claude', model, provider: 'subscription', launch },
    });
  }

  async command<
    N extends 'sessions.open' | 'sessions.send' | 'sessions.answer' | 'sessions.interrupt' | 'sessions.stop',
  >(name: N, payload: CommandPayload<N>): Promise<void> {
    const id = `cmd_${randomUUID()}`;
    this.server.send({ kind: 'command', id, name, payload });
    const result = await this.wait(() => this.server.results.find((result) => result.id === id), name, 60_000);
    accepted(result);
  }

  async send(sessionId: string, text: string): Promise<string> {
    const inputId = randomUUID();
    await this.command('sessions.send', { sessionId, inputId, text });
    return inputId;
  }

  event<K extends SessionsEvent['kind']>(
    sessionId: string,
    kind: K,
    from = 0,
  ): Promise<Extract<SessionsEvent, { kind: K }>> {
    return this.wait(() => {
      const event = this.events.slice(from).find((frame) => frame.sessionId === sessionId && frame.event === kind);
      if (event)
        return { ...event.payload, kind, id: event.id, sessionId, owner: event.owner, at: event.at } as Extract<
          SessionsEvent,
          { kind: K }
        >;
    }, `${sessionId} ${kind}`);
  }

  async request(sessionId: string, from = 0): Promise<RequestData> {
    const event = await this.event(sessionId, 'request', from);
    const row = this.items(sessionId).find(({ id }) => id === event.item);
    if (row?.data.kind !== 'request') throw new Error(`request item ${event.item} is missing from the replica`);
    return row.data;
  }

  async answer(sessionId: string, data: RequestData, label?: string): Promise<void> {
    const question = data.request.kind === 'question' ? data.request.questions?.[0] : undefined;
    if (data.request.kind === 'question' && (!question || label === undefined))
      throw new Error('expected an option for a native question');
    const submission = question && label !== undefined
      ? { answers: [{ question: question.id, labels: [label] }] }
      : {};
    const updatedInput = question && label !== undefined
      ? { ...data.input, answers: { [question.question]: label } }
      : data.input;
    await this.command('sessions.answer', {
      sessionId,
      requestId: data.requestId,
      inputId: randomUUID(),
      native: { behavior: 'allow', updatedInput },
      message: null,
      submission,
    });
  }

  stop(): void {
    clearInterval(this.timer);
    this.server.stop();
  }
}

export function accepted(result: Result): Extract<Result, { ok: true }> {
  if (!result.ok) throw new Error(`${result.name} failed: ${JSON.stringify(result.error)}`);
  return result;
}
