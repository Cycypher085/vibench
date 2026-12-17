import type { McpServerStatus, Options, Query, SDKMessage, SDKUserMessage, query } from '@anthropic-ai/claude-agent-sdk';

/** Deterministic native transport. Receipts and output can overtake initialization and interrupts. */
export class FakeSdk {
  readonly inputs: SDKUserMessage[] = [];
  /** The task ids of every Query.stopTask call, in order. */
  readonly stoppedTasks: string[] = [];
  options?: Options;
  failOpen = false;
  acknowledge: boolean | 'queued' = true;
  early: SDKMessage[] = [];
  private messages: SDKMessage[] = [];
  private wake?: () => void;
  private closed = false;
  readonly initialization = Promise.withResolvers<void>();
  automaticReady = true;
  readonly interruptGate = Promise.withResolvers<void>();
  holdInterrupt = false;
  /** What mcpServerStatus() answers, one list per call; the last one again for every call after. */
  mcpStatus: McpServerStatus[][] = [];
  statusCalls = 0;
  failStatus = false;
  /** Awaited before each mcpServerStatus() answers (call 1, 2, …): a slow or a never answering lookup. */
  statusLatency?: (call: number) => Promise<void>;
  /** What getSettings() does; undefined: the query has no such method, as with an SDK that lacks it. */
  getSettings?: () => Promise<unknown>;
  readonly factory: typeof query = ({ prompt, options }) => {
    this.options = options;
    this.messages.push(...this.early);
    if (this.automaticReady) this.initialization.resolve();
    void this.consume(prompt as AsyncIterable<SDKUserMessage>);
    const sdk = this;
    return {
      initializationResult: async () => {
        await sdk.initialization.promise;
        if (sdk.failOpen) throw new Error('native open failed');
        return {};
      },
      interrupt: async () => { if (sdk.holdInterrupt) await sdk.interruptGate.promise; },
      stopTask: async (taskId: string) => { sdk.stoppedTasks.push(taskId); },
      mcpServerStatus: async () => {
        const call = ++sdk.statusCalls;
        await sdk.statusLatency?.(call);
        if (sdk.failStatus) throw new Error('control request failed');
        return sdk.mcpStatus[Math.min(call, sdk.mcpStatus.length) - 1] ?? [];
      },
      ...(sdk.getSettings ? { getSettings: sdk.getSettings } : {}),
      close: () => { sdk.closed = true; sdk.wake?.(); },
      async *[Symbol.asyncIterator]() {
        while (!sdk.closed || sdk.messages.length) {
          const next = sdk.messages.shift();
          if (next) yield next;
          else await new Promise<void>(resolve => { sdk.wake = resolve; });
        }
      },
    } as unknown as Query;
  };
  /** The session_id claude puts on its messages: the one it was opened with, as the real one does until a /clear. */
  get sessionId(): string { return this.options?.sessionId ?? this.options?.resume ?? 'native'; }
  private async consume(prompt: AsyncIterable<SDKUserMessage>) {
    for await (const message of prompt) {
      this.inputs.push(message);
      this.wakeReaders();
      if (this.acknowledge === 'queued') this.emit({ type: 'command_lifecycle', command_uuid: message.uuid, state: 'queued', uuid: 'receipt', session_id: this.sessionId } as unknown as SDKMessage);
      else if (this.acknowledge) this.emit({ ...message, session_id: this.sessionId } as SDKMessage);
    }
  }
  emit(message: SDKMessage) { this.messages.push(message); this.wake?.(); }
  private readonly readers: { count: number; resolve: () => void }[] = [];
  /** Resolves once claude has read this many inputs: tests wait for this instead of for time. */
  received(count: number): Promise<void> {
    if (this.inputs.length >= count) return Promise.resolve();
    return new Promise(resolve => this.readers.push({ count, resolve }));
  }
  private wakeReaders() {
    for (const reader of [...this.readers]) if (this.inputs.length >= reader.count) {
      this.readers.splice(this.readers.indexOf(reader), 1);
      reader.resolve();
    }
  }
}
