import type { DatabaseSync } from 'node:sqlite';
import type {
  CoordinatorBlockResponse,
  CoordinatorDetailVNext,
  CoordinatorEntryVNext,
} from '../../../../packages/http/src/coordinators.ts';
import type { Item, ItemDetail, ItemPage, ItemWithDetail, KnownItem } from '../../../../packages/http/src/sessions.ts';
import type { Api } from '../api.ts';
import { readOverview, fullEntry, threadPages } from '../coordinator-stack.ts';
export type ItemOf<K extends KnownItem['kind']> = Extract<KnownItem, { kind: K }>;
import { requireEvidence, readPages } from './run.ts';

export type Entry<K extends CoordinatorEntryVNext['kind'] = CoordinatorEntryVNext['kind']> = Extract<
  CoordinatorEntryVNext,
  { kind: K }
>;

export interface Snapshot {
  detail: CoordinatorDetailVNext;
  entries: Entry[];
  blocks: CoordinatorBlockResponse[];
  items: Record<string, Item[]>;
}

export async function snapshot(api: Api, path: string): Promise<Snapshot> {
  const detail = await readOverview(api, path);
  const entries: Entry[] = [];
  const numbers = new Set<number>();
  if (detail.router.currentBlock !== null) numbers.add(detail.router.currentBlock);
  for await (const page of threadPages(api, path, 0)) {
    for (const block of page.blocks) numbers.add(block.n);
    for (const entry of page.entries) entries.push(await fullEntry(api, path, entry));
  }
  const blocks = await Promise.all(
    [...numbers].sort((a, b) => a - b).map((n) => api.ok<CoordinatorBlockResponse>('GET', `${path}/blocks/${n}`)),
  );
  const ids = [...detail.router.sessions, ...detail.workers.flatMap((worker) => worker.sessions)].map(({ id }) => id);
  const items = Object.fromEntries(
    await Promise.all(
      ids.map(
        async (id) =>
          [
            id,
            await readPages(
              async (after) => {
                const page = await api.ok<ItemPage>('GET', `/api/sessions/${id}/items?after=${after}&limit=200`);
                return { rows: page.items, more: page.hasMore };
              },
              (item) => item.id,
            ),
          ] as const,
      ),
    ),
  );
  return { detail, entries, blocks, items };
}

/** The session can still be settling after its Coordinator reports idle. */
export function routerQuietSince(db: DatabaseSync, id: string): string | undefined {
  const row = db
    .prepare(`
    SELECT quiet_since
    FROM as_replica_sessions
    WHERE id = ? AND status = 'running'
      AND turn_active = 0 AND busy_since IS NULL AND recovering IS NULL
  `)
    .get(id);
  return typeof row?.quiet_since === 'string' ? row.quiet_since : undefined;
}

export async function itemDetail(api: Api, item: Item): Promise<ItemDetail | null> {
  return (await api.ok<{ item: ItemWithDetail }>('GET', `/api/sessions/${item.sessionId}/items/${item.id}`)).item
    .detail;
}

export function itemsOf<K extends KnownItem['kind']>(items: readonly Item[], kind: K): ItemOf<K>[] {
  return items.filter((item): item is ItemOf<K> => item.kind === kind);
}

export type ItemCursors = Record<string, number>;

export function itemCursors(items: Snapshot['items']): ItemCursors {
  return Object.fromEntries(Object.entries(items).map(([id, rows]) => [id, rows.at(-1)?.id ?? 0]));
}

export async function assertPrivate(
  secret: string,
  before: ItemCursors,
  sessions: Snapshot['items'],
  detail: (item: Item) => Promise<ItemDetail | null>,
): Promise<void> {
  const incomplete: string[] = [];
  for (const [id, all] of Object.entries(sessions)) {
    const items = all.filter((item) => item.id > (before[id] ?? 0));
    for (const input of itemsOf(items, 'user_message')) {
      requireEvidence(!input.text.includes(secret), 'product', `暗号进入 Router 输入 ${id}/${input.id}`);
    }
    for (const tool of itemsOf(items, 'tool_call')) {
      const result = (await detail(tool))?.result;
      const ref = `${id}/${tool.id}`;
      requireEvidence(!result?.text.includes(secret), 'product', `暗号进入 Router 工具结果 ${ref}`);
      if (!result || result.truncated) incomplete.push(ref);
    }
  }
  requireEvidence(!incomplete.length, 'unverified', `Router 工具结果缺失或截断 ${incomplete.join('、')}`);
}

export function onlyInterruptionReferences(
  entries: readonly Pick<Entry, 'seq' | 'expects' | 'placement'>[],
  count: number,
  interruption: readonly number[],
): boolean {
  const pending = entries.filter(
    (entry) => entry.expects !== null && entry.placement.inBatch === null && entry.placement.held !== 'dropped',
  );
  return (
    pending.length === count &&
    pending.every(
      (entry) => entry.expects === 'info' && entry.placement.held === null && interruption.includes(entry.seq),
    )
  );
}

type AttemptIndex = {
  block: { n: number };
  attempts: { n: number; startedAt: string }[];
};

export function newAttempts(before: AttemptIndex[], after: AttemptIndex[]) {
  const keys = new Set(before.flatMap(({ block, attempts }) => attempts.map(({ n }) => `${block.n}/${n}`)));
  return after.flatMap(({ block, attempts }) =>
    attempts.flatMap((a) => {
      const key = `${block.n}/${a.n}`;
      return keys.has(key) ? [] : [{ ...a, batch: block.n, key }];
    }),
  );
}

export function assertAttemptOrder(
  before: AttemptIndex[],
  after: AttemptIndex[],
  targetBatch: number,
  workerEndedAt: string,
) {
  // Equal timestamps are only conclusive for the target batch, whose saved input proves
  // the Worker reply already existed. Elsewhere the order at the same millisecond is unknown.
  for (const attempt of newAttempts(before, after)) {
    const delta = Date.parse(attempt.startedAt) - Date.parse(workerEndedAt);
    requireEvidence(delta >= 0, 'product', `Worker 回完前开始了 Router 尝试 ${attempt.key}`);
    requireEvidence(
      delta !== 0 || attempt.batch === targetBatch,
      'unverified',
      `同刻的 Router 尝试无法定序 ${attempt.key}`,
    );
  }
}

type Reminder = { id: string; dueAt: string; text: string };
type ClockEntry = {
  kind: string;
  seq: number;
  at: string;
  content: { event?: string; reminders?: readonly Reminder[] };
};

export function reminderEvent<T>(entries: readonly T[], reminder: Reminder): T | undefined {
  const matching = entries.filter((entry) => {
    const e = entry as ClockEntry;
    return (
      e.kind === 'system.event' &&
      e.content.event === 'reminder_due' &&
      e.content.reminders?.some(({ id }) => id === reminder.id)
    );
  });
  requireEvidence(matching.length <= 1, 'product', `提醒 ${reminder.id} 出现 ${matching.length} 条到期记录`);
  const entry = matching[0];
  if (entry === undefined) return undefined;
  const { at, seq, content } = entry as ClockEntry;
  const values = content.reminders!.filter(({ id }) => id === reminder.id);
  requireEvidence(
    values.length === 1 && values[0]?.dueAt === reminder.dueAt && values[0].text === reminder.text,
    'product',
    `提醒 ${reminder.id} 的到期记录 E:${seq} 与登记不符`,
  );
  requireEvidence(Date.parse(at) >= Date.parse(reminder.dueAt), 'product', `提醒 ${reminder.id} 提前触发 E:${seq}`);
  requireEvidence(
    Date.parse(at) <= Date.parse(reminder.dueAt) + 45_000,
    'product',
    `提醒 ${reminder.id} 迟到 E:${seq}`,
  );
  return entry;
}

// A batch tag is chosen by the renderer so it cannot occur in any body. The same
// session input can also start with a brief or end with calls from an earlier attempt.
export function batchBody(text: string, seq: number, kind: Entry['kind']): string | undefined {
  const header = /^Batch sent at [^\n]*<(entry-[a-z0-9]+)> tags\.$/m.exec(text);
  if (!header) return undefined;
  const tag = header[1];
  const batch = text.slice(header.index + header[0].length);
  const prefix = `\n<${tag} id="E:${seq}" kind="${kind}" `;
  const start = batch.indexOf(prefix);
  if (start === -1) return undefined;
  const openEnd = batch.indexOf('\n', start + prefix.length);
  const end = batch.indexOf(`\n</${tag}>`, openEnd + 1);
  if (openEnd === -1 || end === -1) return undefined;
  return batch.slice(openEnd + 1, end);
}
