import { API_VERSION, TUNNEL_VERSION } from '@vibench/connection/version';
import type { UpdateStatus } from '@vibench/http';
import { z } from 'zod';
import type { Config } from '../config.ts';

const version = z.string().regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const release = z.object({
  schema: z.literal(1),
  channel: z.literal('stable'),
  version,
  build: z.string().regex(/^[a-f0-9]{40}$/),
  sha256: hash,
  contentId: hash,
  archive: z.string().regex(/^[0-9A-Za-z._+-]+\.tar\.gz$/),
  size: z.number().int().positive(),
  apiVersion: z.number().int().positive().optional(),
  tunnelVersion: z.number().int().positive().optional(),
  notes: z.string().optional(),
  minUpgradeFrom: version.optional(),
  promotedFrom: z.string().optional(),
});

// Stable versions have exactly three decimal components without leading zeroes.
function newer(candidate: string, current: string): boolean {
  const installed = current.split('.');
  for (const [index, part] of candidate.split('.').entries()) {
    const old = installed[index]!;
    if (part !== old) return part.length === old.length ? part > old : part.length > old.length;
  }
  return false;
}

async function readManifest(response: Response) {
  if (!response.ok || !response.body) throw new Error('http');
  const bytes = new Uint8Array(65536);
  let length = 0;
  const reader = response.body.getReader();
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (length + value.length > bytes.length) {
      await reader.cancel();
      throw new RangeError();
    }
    bytes.set(value, length);
    length += value.length;
  }
  return release.parse(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, length))));
}

interface IO {
  now(): number;
  request(req: Request): Promise<Response>;
  schedule(fn: () => Promise<void>, ms: number): () => void;
}

export function startUpdates(
  { version: current, update }: Pick<Config, 'version' | 'update'>,
  io: IO = {
    now: Date.now,
    request: (req) => fetch(req),
    schedule(fn, ms) {
      const timer = setTimeout(fn, ms);
      return () => clearTimeout(timer);
    },
  },
) {
  let state: UpdateStatus = { current: current ?? null, latest: null, checkedAt: null, error: null };
  let cancel: (() => void) | undefined;
  const stop = new AbortController();
  if (update?.channel === 'stable' && update.check && current && version.safeParse(current).success) {
    const check = async () => {
      const start = io.now();
      try {
        const req = new Request(update.url, {
          headers: { 'user-agent': 'vibench' },
          redirect: 'error',
          credentials: 'omit',
          signal: AbortSignal.any([stop.signal, AbortSignal.timeout(15000)]),
        });
        const m = await readManifest(await io.request(req));
        const latest = newer(m.version, current)
          ? {
              version: m.version,
              notes: m.notes ?? '',
              affectsPhone: m.apiVersion !== API_VERSION || m.tunnelVersion !== TUNNEL_VERSION,
            }
          : null;
        state = { current, latest, checkedAt: io.now(), error: null };
      } catch (error) {
        const reason =
          error instanceof DOMException && error.name === 'TimeoutError'
            ? '检查超时'
            : error instanceof RangeError
              ? '清单超过 64 KB'
              : error instanceof SyntaxError || error instanceof z.ZodError
                ? '清单格式错误'
                : '无法下载更新清单';
        state = { ...state, error: reason };
      }
      if (!stop.signal.aborted) cancel = io.schedule(check, Math.max(0, 86400000 - (io.now() - start)));
    };
    cancel = io.schedule(check, 60000);
  }
  return {
    read: () => state,
    close() {
      cancel?.();
      stop.abort();
    },
  };
}
