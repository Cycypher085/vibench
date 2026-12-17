import { findRun } from './runs.ts';
import type { WebEvent, WebEventBus } from '../../bus.ts';
import type { Db } from '../../db/client.ts';
import type { Logger } from '../../logger.ts';
import { holders } from './main-branch.ts';
import { issueChanged, revisionOf } from '../issues/changes.ts';
import { pendingAt, pendingPlaces } from './queue.ts';
import type { IssueSessionService } from './service.ts';

// When the head of a queue for the main branch is admitted (kb/plans/2026-11-09-auto-queue.md「准入」).
// It only decides when and which; IssueSessionService.admitHead does the admitting. A round looks at every
// place some entry waits for: the head goes once nobody else holds the place and its device is online,
// one at a time per place. Rounds follow the pushes that can free a place, a fallback timer while
// anything waits, and the server's recovery after a restart.

const WATCHED = new Set<WebEvent['type']>(['issue.updated', 'session.updated', 'session.deleted', 'device.updated']);

export interface QueuePumpOptions {
  db: Db;
  bus: WebEventBus;
  sessions: Pick<IssueSessionService, 'admitHead' | 'attachQueue'>;
  isOnline: (deviceId: string) => boolean;
  logger: Logger;
  /** Pushes that come together make one round. */
  debounceMs?: number;
  /** While anything waits, a round at least this often. */
  fallbackMs?: number;
}

export class QueuePump {
  private readonly options: QueuePumpOptions;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private fallback: ReturnType<typeof setInterval> | undefined;
  private unsubscribe: (() => void) | undefined;
  private running = false;
  private again = false;
  private closed = false;
  /** Places whose head is being admitted. */
  private readonly admitting = new Set<string>();
  /** Issue.run.queue and Issue.run.mainHold as last pushed by a round, by issue; only in memory. */
  private readonly pushed = new Map<string, string>();

  constructor(options: QueuePumpOptions) {
    this.options = options;
  }

  start(): void {
    this.unsubscribe = this.options.bus.subscribe((event) => {
      if (WATCHED.has(event.type)) this.schedule();
    });
    this.options.sessions.attachQueue(() => this.schedule());
    this.fallback = setInterval(() => {
      if (pendingPlaces(this.options.db).length) this.schedule();
    }, this.options.fallbackMs ?? 60_000);
    this.fallback.unref?.();
  }

  schedule(): void {
    if (this.closed) return;
    if (this.running) {
      this.again = true;
      return;
    }
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.round();
    }, this.options.debounceMs ?? 20);
  }

  close(): void {
    this.closed = true;
    this.unsubscribe?.();
    if (this.timer) clearTimeout(this.timer);
    if (this.fallback) clearInterval(this.fallback);
  }

  private round(): void {
    this.running = true;
    try {
      do {
        this.again = false;
        for (const place of pendingPlaces(this.options.db)) {
          const key = `${place.deviceId}\n${place.cwd}`;
          if (this.admitting.has(key) || !this.options.isOnline(place.deviceId)) continue;
          const head = pendingAt(this.options.db, place)[0];
          if (!head || holders(this.options.db, { id: head.projectId }, place, head.issueId).length) continue;
          this.admitting.add(key);
          void this.admit(key, head.issueId);
        }
        this.refreshViews();
      } while (this.again && !this.closed);
    } finally {
      this.running = false;
    }
  }

  private async admit(key: string, issueId: string): Promise<void> {
    let outcome: Awaited<ReturnType<IssueSessionService['admitHead']>> = 'kept';
    try {
      outcome = await this.options.sessions.admitHead(issueId);
    } catch (error) {
      this.options.logger.warn('admitting a queued issue failed', { issueId, error: String(error) });
    } finally {
      this.admitting.delete(key);
    }
    // Kept: the next push or the fallback tries again, not a loop.
    if (outcome !== 'kept') this.schedule();
  }

  /**
   * A queued issue has no push of its own when what it waits for changes, nor a holder when an entry
   * joins its place: their Issue.run.queue and Issue.run.mainHold are pushed when they changed.
   */
  private refreshViews(): void {
    const { db } = this.options;
    // Queued or holding a place some entry waits for: remembered while so, whatever their view shows.
    const watched = new Set<string>();
    for (const place of pendingPlaces(db)) {
      for (const entry of pendingAt(db, place)) {
        watched.add(entry.issueId);
        for (const holder of holders(db, { id: entry.projectId }, place)) watched.add(holder.id);
      }
    }
    const ids = new Set([...this.pushed.keys(), ...watched]);
    const events: WebEvent[] = [];
    for (const id of ids) {
      const row = findRun(db, id);
      if (!row) {
        this.pushed.delete(id);
        continue;
      }
      const updates = issueChanged(db, id, revisionOf(db, row), 'refreshed');
      const update = updates.find(e => e.type === 'issue.updated');
      if (!update) throw new Error('Missing issue.updated subscription');
      const { queue, mainHold } = update.issue.run;
      const seen = JSON.stringify({ queue, mainHold });
      if (this.pushed.get(id) !== seen) events.push(...updates);
      // An issue that holds two places shows only the newer one (Issue.run.mainHold): an entry at the older
      // one is behind it all the same, and forgetting it would push it again each round, without end.
      if (!watched.has(id) && queue === null && (mainHold === null || mainHold.queuedBehind === 0)) this.pushed.delete(id);
      else this.pushed.set(id, seen);
    }
    if (events.length) this.options.bus.publish(events);
  }
}
