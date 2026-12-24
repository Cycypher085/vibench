import { expect, it } from 'vitest';
import { createPageOutbox } from '../src/app/outbox.ts';
import type { PushStream } from '../src/lib/stream.ts';

it('推送恢复时，页面先换到新的连接再发：回执不算成旧连接的', async () => {
  const done: string[] = [];
  const watchers = new Set<() => void>();
  const stream = {
    state: 'connecting',
    downSince: undefined,
    watch: (listener: () => void) => {
      watchers.add(listener);
      return () => watchers.delete(listener);
    },
  };
  const outbox = createPageOutbox({
    stream: stream as unknown as PushStream,
    deliver: async () => {
      done.push('发出');
      return new Promise(() => {});
    },
    surelyUnsent: () => false,
    storage: () => undefined,
  });
  outbox.send('crd_1', { text: '一', attachments: [] });
  expect(done).toEqual([]);
  // As PushStream does on `ready` (lib/stream.ts): it says it is open, then hands the page over (onReady).
  stream.state = 'open';
  for (const watcher of watchers) watcher();
  done.push('换连接');
  await Promise.resolve();
  expect(done).toEqual(['换连接', '发出']);
  outbox.clear();
});
