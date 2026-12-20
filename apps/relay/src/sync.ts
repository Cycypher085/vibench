import { createHmac, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { grantSchema } from './members.ts';
import type { Store } from './store.ts';

const batch = z.strictObject({ version: z.literal(1), grants: z.array(grantSchema).max(5) });
export interface SyncOptions {
  secret: string;
  fetcher?: (req: Request) => Promise<Response>;
  nonce?: () => string;
  failed?: () => void;
}

async function readBatch(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw new Error('sync_empty');
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 8192) {
      await reader.cancel();
      throw new Error('sync_large');
    }
    chunks.push(value);
  }
  return batch.parse(JSON.parse(Buffer.concat(chunks).toString('utf8')));
}

export async function syncOnce(store: Store, options: SyncOptions, signal = new AbortController().signal) {
  async function post(path: '/access/claim' | '/access/ack', message: object) {
    signal.throwIfAborted();
    const time = String(store.now());
    const nonce = (options.nonce ?? randomUUID)();
    const body = JSON.stringify(message);
    const signature = createHmac('sha256', options.secret)
      .update(['v1', 'POST', path, time, nonce, body].join('\n'))
      .digest('hex');
    const request = new Request('https://vibench.dev' + path, {
      method: 'POST',
      redirect: 'error',
      body,
      signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      headers: {
        'Content-Type': 'application/json',
        'X-Access-Time': time,
        'X-Access-Nonce': nonce,
        'X-Access-Signature': signature,
      },
    });
    const response = await (options.fetcher ?? fetch)(request);
    request.signal.throwIfAborted();
    if (response.status !== (path === '/access/claim' ? 200 : 204)) {
      await response.body?.cancel();
      throw new Error('sync_status');
    }
    return response;
  }

  for (const event of store.pendingEvents()) {
    await post('/access/ack', event);
    signal.throwIfAborted();
    store.acknowledge(event.memberId, event.revision);
  }
  const { grants } = await readBatch(await post('/access/claim', { version: 1 }));
  for (const grant of grants) {
    signal.throwIfAborted();
    // Register immediately before sending. A lost response is retried by a new lease, never a cached success.
    await post('/access/ack', store.register(grant));
  }
}

export function startSync(store: Store, options: SyncOptions) {
  if (options.secret.length < 32) throw new Error('sync_secret_required');
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  let failed = false;
  async function poll() {
    try {
      await syncOnce(store, options, controller.signal);
      failed = false;
    } catch {
      if (!failed && !controller.signal.aborted) options.failed?.();
      failed = true;
    }
    if (!controller.signal.aborted) timer = setTimeout(poll, failed ? 30000 : 10000).unref();
  }
  void poll();
  return () => {
    clearTimeout(timer);
    controller.abort();
  };
}
