import type { PromptSegment } from './api/types.ts';

// A prompt the server rendered, as the session prompt editor holds it (Issue #100,
// kb/docs/web/workbench.md「会话提示词编辑器」): the full text exactly as it goes out, and over it the
// stretches each variable filled in. A stretch shows as a tag until the user expands it; expanding
// changes nothing in the text. What the user changed is read off the text: a stretch whose text is
// no longer its value was edited. The server renders the pieces; the web only joins them.

/** One variable's stretch of the text: from–to, the value it was filled in with, and whether it shows as text. */
export interface PromptTag {
  from: number;
  to: number;
  name: string;
  /** What the server filled in: the stretch is unchanged while its text is this. */
  value: string;
  /** Shown as text the user can change, instead of as a tag. */
  expanded: boolean;
  /**
   * Bound to a field outside the editor (the new-session form's Goal): its value is its text, whoever
   * changed it, so it is never 改过 and has no 还原 (codemirror/tags.ts `setTagValue`).
   */
  bound?: boolean;
}

/** The text that goes out, and the variables' stretches over it in order. */
export interface PromptDraft {
  text: string;
  tags: PromptTag[];
}

export const EMPTY_DRAFT: PromptDraft = { text: '', tags: [] };

/** The pieces joined, each variable's value a stretch of its own, none expanded. */
export function draftFromSegments(segments: PromptSegment[]): PromptDraft {
  let text = '';
  const tags: PromptTag[] = [];
  for (const segment of segments) {
    if ('text' in segment) {
      text += segment.text;
      continue;
    }
    tags.push({
      from: text.length,
      to: text.length + segment.value.length,
      name: segment.variable,
      value: segment.value,
      expanded: false,
    });
    text += segment.value;
  }
  return { text, tags };
}

/** The stretch's text now. */
export function tagText(draft: PromptDraft, tag: PromptTag): string {
  return draft.text.slice(tag.from, tag.to);
}

/**
 * The draft with its tag bound to the field `bound.name` saying the field's value, put in its place as
 * the editor puts it (codemirror/tags.ts setTagValue), the tags after it moved along: what goes out
 * while no editor holds the draft (it is still loading, or not shown). The draft itself when the tag
 * says that already, or is gone.
 */
export function boundDraft(draft: PromptDraft, bound: { name: string; value: string }): PromptDraft {
  const held = draft.tags.find((tag) => tag.bound && tag.name === bound.name);
  if (!held || tagText(draft, held) === bound.value) return draft;
  const shift = bound.value.length - (held.to - held.from);
  return {
    text: draft.text.slice(0, held.from) + bound.value + draft.text.slice(held.to),
    tags: draft.tags.map((tag) => {
      if (tag === held) return { ...tag, to: tag.from + bound.value.length, value: bound.value };
      return tag.from >= held.to ? { ...tag, from: tag.from + shift, to: tag.to + shift } : tag;
    }),
  };
}

/** The user changed what this variable filled in. A bound stretch never is: its value is what it says. */
export function tagEdited(draft: PromptDraft, tag: PromptTag): boolean {
  return !tag.bound && tagText(draft, tag) !== tag.value;
}

export interface DraftSummary {
  /** The text that goes out is not the one the server rendered. */
  changed: boolean;
  /** The template's own text changed (typed, deleted, a tag removed), apart from the variables' values. */
  textChanged: boolean;
  /** How many stretches hold something else than their value. */
  editedTags: number;
}

/** What the user changed from `original`, the draft as it was filled in; expanding alone is no change. */
export function draftSummary(draft: PromptDraft, original: PromptDraft): DraftSummary {
  return {
    changed: draft.text !== original.text,
    textChanged: skeleton(draft) !== skeleton(original),
    editedTags: draft.tags.filter((tag) => tagEdited(draft, tag)).length,
  };
}

/** The text with each stretch replaced by its name: what stays when values change. */
function skeleton(draft: PromptDraft): string {
  let out = '';
  let at = 0;
  for (const tag of draft.tags) {
    out += `${draft.text.slice(at, tag.from)}\u0000${tag.name}\u0000`;
    at = tag.to;
  }
  return out + draft.text.slice(at);
}

/**
 * The line under a dialog's prompt editor: why it cannot start (blank), `clean` while nothing
 * changed, else what changed and that the changed text is what goes out.
 */
export function draftStatus(summary: DraftSummary, blank: boolean, clean: string): string {
  if (blank) return '提示词不能为空或只有空白，改好才能开始。';
  if (!summary.changed) return clean;
  const parts = [summary.textChanged && '改了提示词的文字', summary.editedTags > 0 && `改了 ${summary.editedTags} 处变量`].filter(Boolean);
  return `${parts.length ? parts.join('，') : '改了提示词'}。发出去的是你改过的全文。`;
}

/** 其余也改: a variable changed in one place, its other places still the value it changed from. */
export interface Spread {
  name: string;
  /** What the others still hold. */
  value: string;
  /** What it was changed to. */
  next: string;
  targets: PromptTag[];
}

/**
 * The first edited stretch whose variable still holds its old value elsewhere: the editor offers to
 * change those too. Only for one-line values, old and new; null when there is nothing to offer. A
 * bound stretch is left out both ways: it follows its field, not the others.
 */
export function pendingSpread(draft: PromptDraft): Spread | null {
  for (const tag of draft.tags) {
    if (!tagEdited(draft, tag)) continue;
    const next = tagText(draft, tag);
    if (tag.value.includes('\n') || next.includes('\n')) continue;
    const targets = draft.tags.filter(
      (held) =>
        held !== tag && !held.bound && held.name === tag.name && held.value === tag.value && !tagEdited(draft, held),
    );
    if (targets.length) return { name: tag.name, value: tag.value, next, targets };
  }
  return null;
}

/** The changes that put the new value in the other places, in document order, positions in the text as it is. */
export function spreadChanges(spread: Spread): Array<{ from: number; to: number; insert: string }> {
  return spread.targets
    .map((tag) => ({ from: tag.from, to: tag.to, insert: spread.next }))
    .sort((a, b) => a.from - b.from);
}

/** What a tag says: the variable's name, or with 「值」 its value, short. */
export type TagLabels = 'name' | 'value';

const LABEL_MAX = 40;
const PATH_TAIL_MAX = 48;

/**
 * The tag's words. 「值」: the value itself; its first line when it has several, a long path's end
 * (where the file is told apart), the start of anything else long; 「空」 for none.
 */
export function tagLabel(tag: Pick<PromptTag, 'name' | 'value'>, labels: TagLabels): string {
  if (labels === 'name') return tag.name;
  if (tag.value === '') return '空';
  const [first = ''] = tag.value.split('\n');
  const more = first !== tag.value;
  const chars = [...first];
  if (chars.length > LABEL_MAX && !/\s/.test(first) && first.includes('/'))
    return `…/${pathTail(first)}${more ? '…' : ''}`;
  if (chars.length > LABEL_MAX) return `${chars.slice(0, LABEL_MAX).join('')}…`;
  return more ? `${first}…` : first;
}

/** The last parts of a path that fit, the file's name at least. */
function pathTail(path: string): string {
  const parts = path.split('/').filter((part) => part !== '');
  let tail = parts.pop() ?? '';
  for (let part = parts.pop(); part !== undefined; part = parts.pop()) {
    if (part.length + 1 + tail.length > PATH_TAIL_MAX) break;
    tail = `${part}/${tail}`;
  }
  return tail;
}

/** A long value (several lines, or past 120 characters) on lines of its own shows as a block. */
export function isParagraph(text: string, tag: PromptTag): boolean {
  const long = tag.value.includes('\n') || [...tag.value].length > 120;
  const lineStart = tag.from === 0 || text[tag.from - 1] === '\n';
  const lineEnd = tag.to === text.length || text[tag.to] === '\n';
  return long && lineStart && lineEnd;
}

/** How long a value is: characters as seen, and lines (none when it is empty). */
export function tagStats(value: string): { chars: number; lines: number } {
  return { chars: [...value].length, lines: value === '' ? 0 : value.split('\n').length };
}

/**
 * The tags a reload handed over with the new-session draft, when they fit `text`: in order, not
 * overlapping, inside it, each with its name, value and whether it was expanded. A stretch that no
 * longer holds its value shows as text; a bound one (the Goal's) holds what its text says, as it
 * was shown. Anything else: undefined, the draft then has none.
 */
export function keptPromptTags(kept: unknown, text: string): PromptTag[] | undefined {
  if (!Array.isArray(kept)) return undefined;
  const tags: PromptTag[] = [];
  let end = 0;
  for (const held of kept) {
    if (typeof held !== 'object' || held === null) return undefined;
    const { from, to, name, value, expanded, bound } = held as Record<string, unknown>;
    if (!Number.isInteger(from) || !Number.isInteger(to)) return undefined;
    if (typeof name !== 'string' || typeof value !== 'string' || typeof expanded !== 'boolean') return undefined;
    if (bound !== undefined && typeof bound !== 'boolean') return undefined;
    const start = from as number;
    const stop = to as number;
    if (start < end || stop < start || stop > text.length) return undefined;
    const said = text.slice(start, stop);
    tags.push(
      bound
        ? { from: start, to: stop, name, value: said, expanded, bound }
        : { from: start, to: stop, name, value, expanded: expanded || said !== value },
    );
    end = stop;
  }
  return tags;
}

/** Where 「标签：名称 | 值」 is kept, for every dialog of this browser. */
const TAG_LABELS_KEY = 'vibench:prompt-tag-labels';

type LabelStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** The 「标签」 choice last made in this browser; 「名称」 when none can be read. */
export function readTagLabels(storage: () => LabelStorage | undefined): TagLabels {
  try {
    return storage()?.getItem(TAG_LABELS_KEY) === 'value' ? 'value' : 'name';
  } catch {
    return 'name';
  }
}

export function writeTagLabels(storage: () => LabelStorage | undefined, labels: TagLabels): void {
  try {
    storage()?.setItem(TAG_LABELS_KEY, labels);
  } catch {
    // Not kept this time; the dialog shows the choice all the same.
  }
}
