import { ApiError } from '../../src/lib/api/client.ts';
import {
  createOutbox,
  type Outbox,
  type OutboxOptions,
  type Outgoing,
  type SendingWords,
  sendingWords,
} from '../../src/lib/coordinator-outbox.ts';
import type { ThreadEntry } from '../../src/lib/coordinator-thread.ts';
import { userSays } from '../../src/storybook/coordinator/build.ts';

// The outbox (lib/coordinator-outbox.ts) in a world of the test's own: a clock it winds, a connection it cuts, a tab's
// storage that a reload reads again, and requests it answers one by one.

/** The Thread's entry of what the Server was sent. */
export function entryOf(row: Outgoing, seq: number): ThreadEntry {
  const said = userSays(seq, '2026-12-23T00:00:00.000Z', row.text);
  return { ...said, to: row.to?.name ?? 'router', sendId: row.sendId } as ThreadEntry;
}

export interface Call {
  id: string;
  row: Outgoing;
  signal: AbortSignal;
  /** When it went, and how long after the one before was over. */
  at: number;
  waited: number;
  ok: (seq: number) => Promise<void>;
  fail: (error: unknown) => Promise<void>;
}

interface Timer {
  at: number;
  run: () => void;
}

/** Lets what a promise's end leads to happen. */
const settle = () => new Promise<void>((resolve) => setImmediate(resolve));

export function tabStorage() {
  const items = new Map<string, string>();
  const storage = {
    items,
    full: false,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (storage.full) throw new Error('QuotaExceededError');
      items.set(key, value);
    },
    removeItem: (key: string) => void items.delete(key),
  };
  return storage;
}

interface WorldOptions {
  /** Through the tunnel, which knows what it never handed over. */
  tunnel?: boolean;
  storage?: ReturnType<typeof tabStorage>;
  start?: number;
  host?: string;
  /** Answers by itself, in place of the test. */
  deliver?: OutboxOptions['deliver'];
}

export interface OutboxWorld {
  outbox: Outbox;
  options: OutboxOptions;
  storage: ReturnType<typeof tabStorage>;
  calls: Call[];
  received: [key: string, text: string, seq: number][];
  now: () => number;
  /** The texts in the order they went. */
  sent: () => string[];
  words: (key: string, row?: Outgoing) => SendingWords | null;
  connect: (on: boolean) => void;
  advance: (ms: number) => Promise<void>;
  /** The page is gone and opened again `after` ms later: nothing of the old one runs on. */
  reload: (after: number, host?: string) => Promise<OutboxWorld>;
}

export function outboxWorld({
  tunnel = false,
  storage = tabStorage(),
  start = 1_000_000,
  host = 'local',
  deliver,
}: WorldOptions = {}): OutboxWorld {
  let now = start;
  let gone = false;
  let timers: Timer[] = [];
  let downSince: number | undefined;
  const watchers = new Set<() => void>();
  const calls: Call[] = [];
  const received: OutboxWorld['received'] = [];
  let overAt = start;
  let ids = 0;
  const options: OutboxOptions = {
    storage: () => storage,
    clock: {
      now: () => now,
      after: (ms, run) => {
        const timer = { at: now + ms, run };
        timers.push(timer);
        return () => {
          timers = timers.filter((held) => held !== timer);
        };
      },
    },
    connection: {
      downSince: () => downSince,
      watch: (listener) => {
        watchers.add(listener);
        return () => watchers.delete(listener);
      },
    },
    surelyUnsent: (error) => tunnel && error instanceof ApiError && error.code === 'network_error',
    newId: () => `send-${start}-${++ids}`,
    deliver:
      deliver ??
      ((id, row, signal) =>
        new Promise<ThreadEntry>((resolve, reject) => {
          const over = async (run: () => void) => {
            overAt = now;
            run();
            await settle();
          };
          calls.push({
            id,
            row,
            signal,
            at: now,
            waited: now - overAt,
            ok: (seq) => over(() => resolve(entryOf(row, seq))),
            fail: (error) => over(() => reject(error)),
          });
        })),
  };
  const outbox = createOutbox(options);
  outbox.onReceived((key, row, entry) => received.push([key, row.text, entry.seq]));
  outbox.start(host);
  const world: OutboxWorld = {
    outbox,
    options,
    storage,
    calls,
    received,
    now: () => now,
    sent: () => calls.map(({ row }) => row.text),
    words: (key, row = outbox.rows(key)[0]) =>
      row
        ? sendingWords(row, {
            head: outbox.rows(key).find((each) => each.state !== 'received') === row,
            downSince,
            now,
          })
        : null,
    connect: (on) => {
      if (on === (downSince === undefined)) return;
      downSince = on ? undefined : now;
      for (const listener of [...watchers]) listener();
    },
    advance: async (ms) => {
      const until = now + ms;
      for (;;) {
        await settle();
        const next = timers.filter((timer) => timer.at <= until).sort((a, b) => a.at - b.at)[0];
        if (!next || gone) break;
        timers = timers.filter((timer) => timer !== next);
        now = Math.max(now, next.at);
        next.run();
      }
      now = until;
      await settle();
    },
    reload: async (after, to = host) => {
      gone = true;
      timers = [];
      watchers.clear();
      const next = outboxWorld({ tunnel, storage, start: now + after, host: to, deliver });
      await settle();
      return next;
    },
  };
  return world;
}
