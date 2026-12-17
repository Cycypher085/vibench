import type { Socket } from 'bun';

export class HerdrError extends Error {
  constructor(readonly code: string | number, message: string) { super(message); }
}
export interface Subscription { type: string; pane_id?: string }
export interface HerdrSubscription { close(): void }

/** One newline-delimited RPC exchange. Closing or aborting never leaves a socket behind. */
function exchange(
  socketPath: string,
  method: string,
  params: object,
  onEvent: ((event: unknown) => void) | undefined,
  onEnd: ((reason: HerdrError) => void) | undefined,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<{ result: unknown; subscription: HerdrSubscription }> {
  return new Promise((resolve, reject) => {
    let socket: Socket<undefined> | undefined;
    let ended = false;
    let acknowledged = false;
    let buffer = '';
    const decoder = new TextDecoder();
    const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', abort); };
    const close = () => {
      if (ended) return;
      ended = true; cleanup(); socket?.terminate();
    };
    const fail = (error: HerdrError) => {
      if (ended) return;
      close();
      if (acknowledged) onEnd?.(error);
      else reject(error);
    };
    const abort = () => fail(new HerdrError('aborted', 'herdr request cancelled'));
    const timer = setTimeout(() => fail(new HerdrError('timeout', `herdr ${method} timed out`)), timeoutMs);
    if (signal?.aborted) { abort(); return; }
    signal?.addEventListener('abort', abort, { once: true });
    const receive = (line: string) => {
      const frame = JSON.parse(line);
      if (frame?.error) throw new HerdrError(frame.error.code ?? 'error', frame.error.message ?? 'herdr RPC failed');
      if (acknowledged) { onEvent?.(frame); return; }
      if (!frame || frame.id !== 'vibench' || !Object.hasOwn(frame, 'result'))
        throw new HerdrError('unsupported', `invalid herdr ${method} response`);
      if (onEvent && frame.result?.type !== 'subscription_started')
        throw new HerdrError('unsupported', 'herdr did not confirm subscription_started');
      acknowledged = true;
      // For subscriptions the timeout covers admission only, not the stream lifetime.
      clearTimeout(timer);
      resolve({ result: frame.result, subscription: { close } });
      if (!onEvent) close();
    };
    Bun.connect<undefined>({
      unix: socketPath,
      socket: {
        open: (connected) => {
          socket = connected;
          if (ended) { connected.terminate(); return; }
          connected.write(JSON.stringify({ id: 'vibench', method, params }) + '\n');
        },
        data: (_connected, data) => {
          if (ended) return;
          // This is the external JSON boundary: malformed input must end the exchange, not escape the callback.
          try {
            buffer += decoder.decode(data, { stream: true });
            if (buffer.length > 8 * 1024 * 1024) throw new HerdrError('unsupported', 'herdr frame exceeds 8 MiB');
            let end: number;
            while (!ended && (end = buffer.indexOf('\n')) >= 0) {
              const line = buffer.slice(0, end); buffer = buffer.slice(end + 1);
              if (line.trim()) receive(line);
            }
          } catch (error) {
            fail(error instanceof HerdrError ? error : new HerdrError('unsupported', String(error)));
          }
        },
        close: () => fail(new HerdrError('disconnected', `herdr ${method} connection closed`)),
        error: (_connected, error) => fail(new HerdrError('disconnected', error.message)),
      },
    }).catch((error: unknown) => fail(new HerdrError('not_running', String(error))));
  });
}

export async function request(socketPath: string, method: string, params: object, timeoutMs = 5000, signal?: AbortSignal): Promise<unknown> {
  return (await exchange(socketPath, method, params, undefined, undefined, timeoutMs, signal)).result;
}
export async function subscribe(
  socketPath: string, subscriptions: Subscription[], onEvent: (event: unknown) => void,
  onEnd: (reason: HerdrError) => void, timeoutMs = 5000, signal?: AbortSignal,
): Promise<HerdrSubscription> {
  return (await exchange(socketPath, 'events.subscribe', { subscriptions }, onEvent, onEnd, timeoutMs, signal)).subscription;
}
