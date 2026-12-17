import type { HerdrTerminalScrollInput } from '@vibench/http';
import { wheelText } from './keys.ts';

export function swipeStep(dx: number, dy: number): number {
  return Math.abs(dy) >= 24 && Math.abs(dy) > Math.abs(dx) ? -Math.sign(dy) : 0;
}
const linesByKind = new Map([
  ['claude', 1],
  ['codex', 1],
]);
export function wheelLines(kind?: string): number {
  return linesByKind.get(kind ?? '') ?? 1;
}
export function notchesPerPage(rows: number, linesPerNotch: number): number {
  return Math.max(1, Math.round(Math.max(1, Math.floor(rows / 2)) / linesPerNotch));
}
export function wheelQueueCap(kind?: string): number {
  return kind === 'claude' ? 8 : 40;
}
interface ScrollRequest {
  unit: 'pages' | 'notches';
  amount: number;
  rows: number;
  cell: { column: number; row: number };
  onScroll: (input: string | HerdrTerminalScrollInput) => Promise<void>;
}
type ScrollSender = (request: ScrollRequest) => Promise<void>;

/** Claude keys page half its history area without wheel acceleration; Codex keys page almost a full screen. */
export function scrollSender(kind?: string): ScrollSender {
  return async ({ unit, amount, rows, cell, onScroll }) => {
    if (kind === 'claude' && unit === 'pages') {
      const key = amount > 0 ? '\x1b[6~' : '\x1b[5~';
      await onScroll(key.repeat(Math.abs(amount)));
      return;
    }
    const notches = unit === 'pages' ? amount * notchesPerPage(rows, wheelLines(kind)) : amount;
    if (kind === 'claude' || kind === 'codex') {
      await onScroll(wheelText(notches, cell));
    } else {
      await onScroll({ direction: notches < 0 ? 'up' : 'down', steps: Math.abs(notches), ...cell });
    }
  };
}

// undefined net means discarded (clear/failure), unlike a successful net-zero gesture group.
export interface ScrollState { active: boolean; net: number | undefined }
export class ScrollQueue {
  private active = false;
  private pending = 0;
  private sent = 0;
  private generation = 0;
  constructor(private readonly options: {
    cap: number;
    send: (amount: number) => Promise<void>;
    onChange: (state: ScrollState) => void;
  }) {}
  add(amount: number): void {
    if (!amount) return;
    if (this.active) {
      this.pending = this.clamp(this.pending + amount);
      this.changed();
    } else {
      this.sent = 0;
      void this.dispatch(this.clamp(amount), this.generation);
    }
  }
  clear(): void {
    this.generation++;
    this.active = false;
    this.pending = this.sent = 0;
    this.options.onChange({ active: false, net: undefined });
  }
  private clamp(amount: number): number {
    return Math.max(-this.options.cap, Math.min(this.options.cap, amount));
  }
  private changed(): void {
    this.options.onChange({ active: this.active, net: this.sent + this.pending });
  }
  private async dispatch(amount: number, generation: number): Promise<void> {
    this.active = true;
    this.sent += amount;
    this.changed();
    // This is the queue's async boundary: the sender displays errors, the queue only discards work.
    try {
      await this.options.send(amount);
    } catch {
      if (generation === this.generation) this.clear();
      return;
    }
    if (generation !== this.generation) return;
    const next = this.pending;
    this.pending = 0;
    if (next) void this.dispatch(next, generation);
    else { this.active = false; this.changed(); }
  }
}
