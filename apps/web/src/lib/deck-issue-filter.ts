/** The filter over the Issues of the left column: what is in the input, and the words the list is read with. */
export interface IssueFilter {
  text: string;
  /** Trimmed. Follows `text` once the typing stops, and at once when it is cleared. */
  q: string;
}

export const FILTER_DELAY = 200;

interface FilterSlot {
  get(): IssueFilter | undefined;
  set(value: IssueFilter | undefined): void;
}

export function typeFilter(slot: FilterSlot, text: string) {
  slot.set(text ? { text, q: text.trim() ? (slot.get()?.q ?? '') : '' } : undefined);
}

/** Starts waiting for the typing to stop. Returns how to give up, when there is something to wait for. */
export function settleFilter(slot: FilterSlot) {
  const held = slot.get();
  const q = held?.text.trim();
  if (!held || q === undefined || q === held.q) return;
  const timer = setTimeout(() => slot.set({ text: held.text, q }), FILTER_DELAY);
  return () => clearTimeout(timer);
}
