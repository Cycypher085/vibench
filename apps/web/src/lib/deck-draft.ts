import type { ReloadDrafts } from './connection/reload-drafts.ts';

export interface DeckHandover<T> {
  key: string;
  keep: (draft: T) => unknown;
  restore: (kept: unknown) => T | undefined;
}

export type DraftKind = 'composer' | 'issue' | 'comment' | 'filter';

// A slot belongs to just one login. Async upload callbacks retain that slot, never a key
// that could resolve to a later user's draft. Edits replace the snapshot, including edits
// made while a save is in flight.
class DraftSlot<T> {
  private value?: T;
  private live = true;
  private handover?: { drafts: ReloadDrafts; key: string; keep: DeckHandover<T>['keep'] };
  private release?: () => void;
  private listeners = new Set<() => void>();

  get = () => this.value;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  // Called after React commits the view. The slot, including pending uploads, outlives
  // subscriptions to it. Only clearing the draft or leaving this login ends its lease.
  bindReload(drafts: ReloadDrafts, { key, keep, restore }: DeckHandover<T>) {
    if (!this.live || this.handover) return;
    this.handover = { drafts, key, keep };
    const kept = drafts.take(key, restore);
    if (this.value === undefined) this.set(kept);
    else this.register();
  }

  private register() {
    if (!this.handover || this.release) return;
    const { drafts, key, keep } = this.handover;
    this.release = drafts.keep(key, () => (this.value === undefined ? undefined : keep(this.value)));
  }

  set = (value: T | undefined) => {
    if (!this.live || Object.is(this.value, value)) return;
    this.value = value;
    if (value === undefined) {
      this.release?.();
      this.release = undefined;
      if (this.handover) this.handover.drafts.drop(this.handover.key);
    } else this.register();
    for (const listener of this.listeners) listener();
  };

  clearIf(snapshot: T) {
    if (this.value === snapshot) this.set(undefined);
  }

  discard() {
    this.set(undefined);
    this.live = false;
    this.listeners.clear();
  }
}

export class DeckDrafts {
  private slots = new Map<string, DraftSlot<unknown>>();

  slot<T>(kind: DraftKind, id: string | null): DraftSlot<T> {
    const key = JSON.stringify([kind, id]);
    if (!this.slots.has(key)) this.slots.set(key, new DraftSlot());
    return this.slots.get(key) as DraftSlot<T>;
  }

  clear() {
    for (const slot of this.slots.values()) slot.discard();
    this.slots.clear();
  }
}
