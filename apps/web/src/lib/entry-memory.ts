/** What a page may keep per history entry: a scroll position, whether a fold is open, a picked tab. */
export type Kept = number | boolean | string;

/** The most history entries kept; the one written longest ago goes first. */
export const MAX_ENTRIES = 50;

/** The written form's version; a form of another version reads as empty. */
const VERSION = 1;

/**
 * What the Issue column keeps per history entry (the browser's key of the entry, `useLocation().key`),
 * so that going back or forward to it finds the page as it was left: how far it was scrolled, which
 * folds were open. Under each entry the values go by name. Only the `MAX_ENTRIES` entries written
 * most recently are kept. Pure: where it lives and when it is written down is `app/entry-memory.ts`.
 */
export class EntryMemory {
  // The order of the keys is the order of writing: the first is the one to go.
  private readonly entries = new Map<string, Map<string, Kept>>();

  read(entry: string, name: string): Kept | undefined {
    return this.entries.get(entry)?.get(name);
  }

  write(entry: string, name: string, value: Kept): void {
    // A number that JSON cannot hold would come back as something else.
    if (typeof value === 'number' && !Number.isFinite(value)) return;
    const values = this.entries.get(entry) ?? new Map<string, Kept>();
    // Written again, the entry is the newest.
    this.entries.delete(entry);
    this.entries.set(entry, values);
    values.set(name, value);
    this.trim();
  }

  /** Drops what one entry held. */
  forget(entry: string): void {
    this.entries.delete(entry);
  }

  clear(): void {
    this.entries.clear();
  }

  serialize(): string {
    const entries = [...this.entries].map(([entry, values]) => [entry, [...values]]);
    return JSON.stringify({ v: VERSION, entries });
  }

  /** Reads what `serialize` wrote; anything else (no record, damaged, an older form) is an empty memory. */
  static parse(raw: string | null | undefined): EntryMemory {
    const memory = new EntryMemory();
    if (!raw) return memory;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return memory;
    }
    const entries = readEntries(parsed);
    if (!entries) return memory;
    for (const [entry, values] of entries) memory.entries.set(entry, values);
    memory.trim();
    return memory;
  }

  private trim(): void {
    while (this.entries.size > MAX_ENTRIES) {
      const oldest = this.entries.keys().next();
      if (oldest.done) return;
      this.entries.delete(oldest.value);
    }
  }
}

const isKept = (value: unknown): value is Kept =>
  typeof value === 'boolean' || typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value));

/** The entries of a written memory, or undefined when its shape is not the one `serialize` writes. */
function readEntries(parsed: unknown): [string, Map<string, Kept>][] | undefined {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined;
  const { v, entries } = parsed as { v?: unknown; entries?: unknown };
  if (v !== VERSION || !Array.isArray(entries)) return undefined;
  const read: [string, Map<string, Kept>][] = [];
  for (const pair of entries) {
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== 'string' || !Array.isArray(pair[1]))
      return undefined;
    const values = new Map<string, Kept>();
    for (const value of pair[1]) {
      if (!Array.isArray(value) || value.length !== 2 || typeof value[0] !== 'string' || !isKept(value[1]))
        return undefined;
      values.set(value[0], value[1]);
    }
    read.push([pair[0], values]);
  }
  return read;
}

/** A scroll position is reached when the content is at most this far short of it (heights are whole pixels, scrollTop may not be). */
const SCROLL_SLACK = 1;

/**
 * One step of putting a container back where it was: scroll to `target`, or to the furthest the
 * content allows so far. `reached` is false while the content is still too short (a file or the
 * timeline is being read); the caller steps again when it has grown.
 */
export function scrollStep(
  target: number,
  scrollHeight: number,
  clientHeight: number,
): { top: number; reached: boolean } {
  const wanted = Number.isFinite(target) && target > 0 ? target : 0;
  const furthest = Math.max(0, scrollHeight - clientHeight);
  return { top: Math.min(wanted, furthest), reached: wanted <= furthest + SCROLL_SLACK };
}
