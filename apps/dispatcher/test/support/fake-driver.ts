// A claude driver that records what it is told and emits whatever the test scripts.
// It behaves like the SDK-backed driver where the session manager can observe the difference:
// `started` comes right away, stop() is followed by an `exited` event with code 0.
import type { AgentUpdateReport, AgentVersionReport, JsonObject, ResumeHandle, SessionImage } from '@vibench/protocol';
import type { EventPayload } from '@vibench/sessions';
import {
  DriverStartError,
  type AgentDriver,
  type AgentSession,
  type DriverEvent,
  type EventListener,
  type InspectOptions,
  type OpenOptions,
} from '../../src/agents/interface.ts';
import { CommandError } from '../../src/errors.ts';
import { transcriptPath } from '../../src/agents/claude/transcript.ts';

export class FakeDriver implements AgentDriver {
  readonly agent = 'claude' as const;
  close?: AgentDriver['close'];
  async inspect(_signal: AbortSignal, _options?: InspectOptions) {
    return { agent: this.agent, installed: true, authenticated: true, models: [] };
  }
  async version(_signal: AbortSignal): Promise<AgentVersionReport> {
    return { agent: this.agent, current: '9.9.9', latest: '9.9.9' };
  }
  async update(_signal: AbortSignal): Promise<AgentUpdateReport> {
    return { agent: this.agent, before: '9.9.9', after: '9.9.9', output: '' };
  }
  create(options: OpenOptions, onEvent: EventListener) {
    return this.open(options, onEvent);
  }
  resume(handle: ResumeHandle, options: OpenOptions, onEvent: EventListener) {
    return this.open(options, onEvent, handle.agentSessionId);
  }
  readonly sessions: FakeAgentSession[] = [];
  /** The next start() fails with this error. */
  failNextStart?: DriverStartError;
  /** Put on every `started` (v23), as the SDK driver does for sessions with MCP servers. */
  startedMcpServers?: EventPayload<'session.started'>['mcpServers'];

  private async open(options: OpenOptions, onEvent: EventListener, resumeId?: string): Promise<AgentSession> {
    const error = this.failNextStart;
    if (error) {
      this.failNextStart = undefined;
      throw error;
    }
    const session = new FakeAgentSession({ ...options, resumeId }, onEvent, this.sessions.length + 1);
    this.sessions.push(session);
    const agentSessionId = resumeId ?? session.agentSessionId;
    session.emit({
      type: 'started',
      agentSessionId,
      cwd: options.cwd,
      transcriptPath: transcriptPath(options.cwd, agentSessionId, {}),
      ...(this.startedMcpServers && { mcpServers: this.startedMcpServers }),
    });
    return session;
  }

  get last(): FakeAgentSession {
    const session = this.sessions.at(-1);
    if (!session) throw new Error('no session was started');
    return session;
  }
}

export class FakeAgentSession implements AgentSession {
  readonly sent: string[] = [];
  /** The images of each send, in the same order as sent; undefined when a send had none. */
  readonly sentImages: (SessionImage[] | undefined)[] = [];
  /** The inputId of each send (v23), in the same order as sent; undefined when a send had none. */
  readonly sentInputIds: (string | undefined)[] = [];
  readonly answers: { requestId: string; response: JsonObject }[] = [];
  /** The task ids of every stopTask, in order. */
  readonly stoppedTasks: string[] = [];
  readonly agentSessionId: string;
  compacts = 0;
  async compact() { this.compacts++; }
  interrupts = 0;
  stopped = false;
  /** Withdraw pending requests on interrupt, as the SDK does, instead of leaving it to the caller. */
  withdrawOnInterrupt = false;
  /** Withdraw pending requests on stop, as the SDK does when the query is closed before claude exits. */
  withdrawOnStop = false;
  private readonly pending = new Set<string>();
  private nextRequest = 1;

  constructor(
    readonly options: OpenOptions & { resumeId?: string },
    private readonly onEvent: EventListener,
    index: number,
  ) {
    this.agentSessionId = `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`;
  }

  emit(event: DriverEvent): void {
    this.onEvent(event);
  }

  message(message: { type: string; [key: string]: unknown }): void {
    this.emit({ type: 'message', message });
  }

  /** claude asks something. Returns the request id. */
  request(toolName: string, input: Record<string, unknown>, toolUseId?: string): string {
    const requestId = `fake_req_${this.nextRequest++}`;
    this.pending.add(requestId);
    this.emit({ type: 'request', requestId, name: toolName, toolUseId, input });
    return requestId;
  }

  exit(exitCode: number | null, error?: { message: string; detail?: string }): void {
    this.emit({ type: 'exited', exitCode, signal: null, error });
  }

  async send(text: string, images?: SessionImage[], inputId?: string): Promise<void> {
    if (this.stopped) throw new CommandError('session_not_found', 'closed');
    this.sent.push(text);
    this.sentImages.push(images);
    this.sentInputIds.push(inputId);
  }

  async interrupt(): Promise<void> {
    this.interrupts += 1;
    if (!this.withdrawOnInterrupt) return;
    for (const requestId of this.pending) this.emit({ type: 'request_cancelled', requestId, reason: 'interrupted' });
    this.pending.clear();
  }

  async stopTask(taskId: string): Promise<void> {
    if (this.stopped) throw new CommandError('session_not_found', 'closed');
    this.stoppedTasks.push(taskId);
  }

  private stopping?: Promise<void>;
  stop(): Promise<void> {
    return (this.stopping ??= this.close());
  }
  private async close(): Promise<void> {
    this.stopped = true;
    if (this.withdrawOnStop) {
      for (const requestId of this.pending) this.emit({ type: 'request_cancelled', requestId, reason: 'withdrawn' });
      this.pending.clear();
    }
    await new Promise<void>(resolve => setTimeout(resolve, 1));
    this.exit(0);
  }

  async answer(requestId: string, response: JsonObject): Promise<void> {
    if (!this.pending.delete(requestId)) throw new CommandError('request_not_found', 'request missing');
    this.answers.push({ requestId, response });
  }
}
