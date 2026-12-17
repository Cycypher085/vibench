import { invertedEffects, isolateHistory } from '@codemirror/commands';
import {
  Annotation,
  type ChangeDesc,
  type ChangeSpec,
  EditorState,
  type Extension,
  StateEffect,
  type StateEffectType,
  StateField,
  type Text,
  Transaction,
  type TransactionSpec,
} from '@codemirror/state';
import { type PromptDraft, type PromptTag, type Spread, spreadChanges } from '@/lib/prompt-draft.ts';

// The variables' stretches of a session prompt as CodeMirror keeps them (Issue #100): the document
// is the full text that goes out, and each stretch is a range moved with every change. A collapsed
// stretch is covered by its tag (tag-view.ts) and cannot be entered: text typed at its edges stays
// outside, and a change that takes it whole removes it. An expanded one is text: what is typed at
// its edges goes into it.
//
// Undo and redo do not read the stretches back by those rules: the text undo puts back next to a
// stretch was outside it or in it, and where it lands does not say which. So the undo history
// (@codemirror/commands, patched: patches/, apps/web/AGENTS.md) keeps with each change the stretches
// it removed (restoreTag) and the ranges of those it reached (placeTag), and undo sets them.
//
// A bound stretch (the new-session form's Goal, kb/plans/2026-11-21-session-goals-and-issue-materials.md
// 「表单、模板与逐字发送」) shows a field of the dialog: its value is its text, typed in the editor or set
// from the field (setTagValue, outside the undo history). Removed, it stays removed whatever the field
// does; undo putting it back puts in the field's value of then. Once the field wrote the value, a step
// from before that puts back the text around the stretch, not the stretch's own, which stays the
// field's; a step from after it puts back the stretch's own text too, as kept with its range
// (boundFollowUp).

/** A stretch with the id the editor knows it by. */
export interface HeldTag extends PromptTag {
  id: number;
}

/** Show the stretch as text. */
export const expandTag = StateEffect.define<number>();
/** Show the stretch as its tag again. */
export const collapseTag = StateEffect.define<number>();
/** Drop the stretch (an empty value's tag, which has no text to delete). */
const removeTag = StateEffect.define<number>();
/**
 * Put a removed stretch back: undo. Positions in the document after the transaction, which the undo
 * history keeps right through the steps joined with it and the changes made outside it (the patch).
 * `index`: where it was among the stretches, which their positions do not say for empty ones at one place.
 */
const restoreTag = StateEffect.define<{ tag: HeldTag; side: Side; index: number }>({
  map: ({ tag, side, index }, mapping) => ({
    tag: { ...tag, ...through(tag, side === 'bound' ? 'alone' : side, mapping) },
    side,
    index,
  }),
});

/** Where a stretch was before a change that reached it. */
interface Placed {
  id: number;
  from: number;
  to: number;
  side: Side;
  /** The bound stretch's text then, and how many times its field had written it (writesField). */
  text?: string;
  writes: number;
}

/**
 * Set a stretch back where it was: undo and redo. Positions in the document after the transaction. Of
 * several for one stretch in a transaction (steps the history joined, the later ones mapped through the
 * earlier) the last is the earliest step's own, never mapped through a step, and it stands.
 */
const placeTag = StateEffect.define<Placed>({
  map: (placed, mapping) => ({ ...placed, ...through(placed, placed.side, mapping) }),
});

/** Where a stretch is by the bound one: it, before it, after it; 'alone' with no bound stretch. */
type Side = 'before' | 'bound' | 'after' | 'alone';

function sideOf(tag: HeldTag, tags: readonly HeldTag[]): Side {
  if (tag.bound) return 'bound';
  const bound = tags.findIndex((held) => held.bound);
  if (bound < 0) return 'alone';
  return tags.indexOf(tag) < bound ? 'before' : 'after';
}

/**
 * A stretch's range through the bound stretch's text written from outside (the changes made outside
 * the undo history are these): the bound one takes in what is written at its place, the stretches
 * before it stay before that and those after it after, whether they are expanded or not. With no bound
 * stretch nothing is written from outside, and the range only goes through the steps joined with its
 * own, where an earlier step's range stands anyway.
 */
function through(range: { from: number; to: number }, side: Side, mapping: ChangeDesc): { from: number; to: number } {
  const [start, end] = side === 'before' ? [-1, -1] : side === 'after' ? [1, 1] : side === 'bound' ? [-1, 1] : [1, -1];
  const from = mapping.mapPos(range.from, start);
  return { from, to: Math.max(from, mapping.mapPos(range.to, end)) };
}

/**
 * A bound stretch's new value from outside the editor, its text replaced from `from` by a change of
 * the same transaction: the stretch takes the new text whole, is not removed for it, and stays
 * expanded or collapsed. Position in the document after the transaction.
 */
const setTagValue = StateEffect.define<{ id: number; from: number; value: string }>({
  map: (set, mapping) => ({ ...set, from: mapping.mapPos(set.from, -1) }),
});

/** The value from outside for the bound stretch of this name: the new-session form's Goal. */
export interface BoundValue {
  name: string;
  value: string;
}

/** The value from outside as the editor was last told it (boundSpec); null: none, the merge and rebase dialogs. */
const setBound = StateEffect.define<BoundValue | null>();
const boundField = StateField.define<BoundValue | null>({
  create: () => null,
  update: (held, tr) => tr.effects.reduce((value, effect) => (effect.is(setBound) ? effect.value : value), held),
});

/** The bound stretch's field wrote its value (boundSpec): the user changed it there, not in the stretch. */
const fieldWrite = Annotation.define<boolean>();

/**
 * How many times the field wrote the bound stretch's value. A step from before the last of them still
 * puts back the text around the stretch exactly, but the stretch's text stays the field's; a step from
 * after it puts the stretch's text back as well (boundFollowUp). What boundFollowUp itself writes to set
 * that right is not the field writing.
 */
const writesField = StateField.define<number>({
  create: () => 0,
  update: (count, tr) => (tr.annotation(fieldWrite) ? count + 1 : count),
});

let lastId = 0;

export const tagsField = StateField.define<HeldTag[]>({
  create: () => [],
  update(tags, tr) {
    const expanding = idsOf(tr, expandTag);
    let next = tr.docChanged ? mapTags(tags, tr, expanding) : tags;
    let restored = false;
    for (const effect of tr.effects) {
      if (effect.is(expandTag)) next = next.map((tag) => (tag.id === effect.value ? { ...tag, expanded: true } : tag));
      else if (effect.is(collapseTag))
        next = next.map((tag) => (tag.id === effect.value ? { ...tag, expanded: false } : tag));
      else if (effect.is(removeTag)) next = next.filter((tag) => tag.id !== effect.value);
      else if (effect.is(restoreTag)) {
        const { tag, index } = effect.value;
        const others = next.filter((held) => held.id !== tag.id);
        next = [...others.slice(0, index), tag, ...others.slice(index)];
        restored = true;
      } else if (effect.is(placeTag)) {
        const { id, from, to } = effect.value;
        next = next.map((tag) => (tag.id === id ? { ...tag, from, to } : tag));
      } else if (effect.is(setTagValue)) {
        const { id, from, value } = effect.value;
        next = next.map((tag) => (tag.id === id ? { ...tag, from, to: from + value.length, value } : tag));
      }
    }
    if (next === tags) return tags;
    const doc = tr.newDoc;
    return apart(restored ? ordered(next) : next).map((tag) => {
      const text = doc.sliceString(tag.from, tag.to);
      // A bound stretch's value is its text: typed in it, put back by undo, set from outside.
      if (tag.bound) return text === tag.value ? tag : { ...tag, value: text };
      // A collapsed stretch whose text changed under it (an input method, say) shows as the text it is.
      return !tag.expanded && text !== tag.value ? { ...tag, expanded: true } : tag;
    });
  },
});

/** The transaction undoes or redoes a step of the history. */
function isStep(tr: Transaction): boolean {
  return tr.isUserEvent('undo') || tr.isUserEvent('redo');
}

/** The ids an effect of this type names in the transaction. */
function idsOf(tr: Transaction, type: StateEffectType<number>): Set<number> {
  return new Set(tr.effects.filter((effect) => effect.is(type)).map((effect) => effect.value as number));
}

/**
 * The stretches the transaction's changes do not remove, whatever they take: their value is being set
 * (setTagValue), or undo or redo sets them back where they were (placeTag).
 */
function keptIds(tr: Transaction): Set<number> {
  return new Set(
    tr.effects.flatMap((effect) => (effect.is(setTagValue) || effect.is(placeTag) ? [effect.value.id] : [])),
  );
}

/**
 * The stretches moved through the transaction's changes; those a change took whole are gone, unless
 * they are kept (keptIds). That is for the user's typing. With the bound stretch's value being set, the
 * changes are to its text alone and the others keep to their side of it (through). In an undo or a redo
 * a stretch whose range is not set back (placeTag) is one the step did not reach: none of the text put
 * back is its own, even where that lands at its edge by now (the bound stretch's text between them
 * gone since), and it is not removed; an empty one keeps to its side of the bound one.
 */
function mapTags(tags: HeldTag[], tr: Transaction, expanding: Set<number>): HeldTag[] {
  const { changes } = tr;
  const doc = tr.startState.doc;
  const kept = keptIds(tr);
  const setting = tr.effects.some((effect) => effect.is(setTagValue));
  const stepping = isStep(tr);
  const next: HeldTag[] = [];
  for (const tag of tags) {
    if (setting ? !tag.bound : stepping && !kept.has(tag.id)) {
      const range = through(tag, setting || tag.from === tag.to ? sideOf(tag, tags) : 'alone', changes);
      next.push(range.from === tag.from && range.to === tag.to ? tag : { ...tag, ...range });
      continue;
    }
    const open = tag.expanded || expanding.has(tag.id);
    if (!kept.has(tag.id) && removedBy(tag, open, doc, changes)) continue;
    // Expanded: text typed at either edge is part of the value. Collapsed: it is not.
    const from = changes.mapPos(tag.from, open ? -1 : 1);
    const to = changes.mapPos(tag.to, open ? 1 : -1);
    next.push(from === tag.from && to === tag.to ? tag : { ...tag, from, to: Math.max(from, to) });
  }
  return next;
}

/**
 * A change to `doc` took the stretch: a collapsed one deleted whole (backspace on its tag), an expanded
 * one deleted together with text around it. Deleting only an expanded value leaves it, empty. An empty
 * value goes with a deletion around its place. The bound one (the Goal) also goes with its paragraph:
 * a deletion from before its line up to its place, or the whole text replaced (select all); otherwise
 * it would stay after the text above, or after what was typed in its place, and the value from outside
 * would be written there.
 */
function removedBy(tag: PromptTag, open: boolean, doc: Text, changes: ChangeDesc): boolean {
  let removed = false;
  changes.iterChangedRanges((fromA, toA) => {
    if (removed || fromA === toA) return;
    if (tag.from < tag.to) removed = fromA <= tag.from && toA >= tag.to && (!open || toA - fromA > tag.to - tag.from);
    else if (fromA < tag.from && toA > tag.from) removed = true;
    else if (tag.bound) removed = (fromA < doc.lineAt(tag.from).from && toA >= tag.from) || (fromA === 0 && toA === doc.length);
  });
  return removed;
}

/** A change touches the stretch: in it, at one of its edges, or across one. */
function reachedBy(tag: PromptTag, changes: ChangeDesc): boolean {
  let reached = false;
  changes.iterChangedRanges((fromA, toA) => {
    if (fromA <= tag.to && toA >= tag.from) reached = true;
  });
  return reached;
}

/** In document order (those at one place as they are), a stretch put back cutting short one that grew over its place. */
function ordered(tags: HeldTag[]): HeldTag[] {
  const sorted = [...tags].sort((a, b) => a.from - b.from || a.to - b.to);
  return sorted.map((tag, index) => {
    const next = sorted[index + 1];
    return next && tag.to > next.from ? { ...tag, to: Math.max(tag.from, next.from) } : tag;
  });
}

/**
 * None reaching over the one before it. Two stretches with no text between them can both take what is
 * typed there (the first expanded, or the second; an empty collapsed one steps behind it): it is the
 * first one's, or outside both, and the second starts after it with all it had.
 */
function apart(tags: HeldTag[]): HeldTag[] {
  let end = 0;
  return tags.map((tag) => {
    const from = Math.max(tag.from, end);
    end = Math.max(tag.to, from);
    return from === tag.from ? tag : { ...tag, from, to: end };
  });
}

/**
 * What undo puts back: removed stretches; the range of each stretch a change reached, as it was before
 * (also for an undo, which redo then takes back as exactly), the bound one's with its text and how many
 * times its field had written it; and around a change of text the expanding
 * or collapsing that came with it (还原, 其余也改). Expanding or collapsing alone is not a change to
 * undo. A stretch put back goes again on redo, whatever the redo's changes look like by the rules for
 * typing (steps joined into one may not look like a removal) and whatever its text is by then: the
 * bound one's value from outside may have taken the place of the text redo would delete (boundFollowUp
 * deletes it).
 */
const tagHistory = invertedEffects.of((tr) => {
  const removed = removedTags(tr);
  const before = heldTags(tr.startState);
  const effects: StateEffect<unknown>[] = removed.map((tag) =>
    restoreTag.of({ tag, side: sideOf(tag, before), index: before.indexOf(tag) }),
  );
  if (tr.docChanged) {
    const writes = tr.startState.field(writesField, false) ?? 0;
    for (const tag of before) {
      if (removed.includes(tag) || !reachedBy(tag, tr.changes)) continue;
      const text = tag.bound ? { text: tr.startState.doc.sliceString(tag.from, tag.to) } : null;
      effects.push(placeTag.of({ id: tag.id, from: tag.from, to: tag.to, side: sideOf(tag, before), ...text, writes }));
    }
  }
  for (const effect of tr.effects) {
    if (effect.is(restoreTag)) effects.push(removeTag.of(effect.value.tag.id));
    else if (tr.docChanged && effect.is(expandTag)) effects.push(collapseTag.of(effect.value));
    else if (tr.docChanged && effect.is(collapseTag)) effects.push(expandTag.of(effect.value));
  }
  return effects;
});

/** The stretches the transaction removes: named (removeTag), or taken by the user's typing; an undo or a redo only removes by name. */
function removedTags(tr: Transaction): HeldTag[] {
  const before = tr.startState.field(tagsField, false);
  if (!before) return [];
  const expanding = idsOf(tr, expandTag);
  const removing = idsOf(tr, removeTag);
  const kept = keptIds(tr);
  const typed = tr.docChanged && !isStep(tr);
  return before.filter(
    (tag) =>
      !kept.has(tag.id) &&
      (removing.has(tag.id) ||
        (typed && removedBy(tag, tag.expanded || expanding.has(tag.id), tr.startState.doc, tr.changes))),
  );
}

/**
 * Removing the bound stretch (the Goal) is a step of its own in the undo history, not joined with the
 * typing before or after it: taking the Goal out of the message is undone, and redone, by itself. Other
 * stretches join as typing does (the merge and rebase dialogs). An input method's composing joins
 * whatever this says.
 */
const boundRemovalStep = EditorState.transactionExtender.of((tr) =>
  !isStep(tr) && removedTags(tr).some((tag) => tag.bound)
    ? { annotations: isolateHistory.of('full') }
    : null,
);

/**
 * The editor's state for a draft: its text exactly (only \n breaks lines, so a \r stays as written)
 * with its stretches, and `extensions` (history, the view's parts).
 */
export function draftState(draft: PromptDraft, extensions: Extension[]): EditorState {
  const held = draft.tags.map((tag) => ({ ...tag, id: ++lastId }));
  return EditorState.create({
    doc: draft.text,
    extensions: [
      EditorState.lineSeparator.of('\n'),
      tagsField.init(() => held),
      boundField,
      writesField,
      tagHistory,
      boundRemovalStep,
      ...extensions,
    ],
  });
}

export function heldTags(state: EditorState): HeldTag[] {
  return state.field(tagsField, false) ?? [];
}

/** The text that goes out and its stretches. */
export function draftOf(state: EditorState): PromptDraft {
  return { text: state.doc.toString(), tags: heldTags(state).map(({ id: _id, ...tag }) => tag) };
}

/**
 * Backspace (backward) or Delete (forward) at `pos` next to a collapsed tag: the whole tag goes, an
 * empty value's too, which has no text to delete. null: nothing of the kind there, the key does what it does.
 */
export function removeTagAt(
  state: EditorState,
  pos: number,
  direction: 'backward' | 'forward',
): TransactionSpec | null {
  const tags = heldTags(state).filter((tag) => !tag.expanded);
  const empty = tags.find((tag) => tag.from === pos && tag.to === pos);
  if (empty) return { effects: removeTag.of(empty.id), userEvent: 'delete' };
  const next = tags.find((tag) => tag.from < tag.to && (direction === 'backward' ? tag.to === pos : tag.from === pos));
  return next ? { changes: { from: next.from, to: next.to }, userEvent: 'delete' } : null;
}

/** 还原: the stretch back to the value it was filled in with, shown as its tag. */
export function restoreSpec(state: EditorState, id: number): TransactionSpec | null {
  const tag = heldTags(state).find((held) => held.id === id);
  if (!tag) return null;
  return {
    changes: { from: tag.from, to: tag.to, insert: tag.value },
    effects: collapseTag.of(id),
    userEvent: 'input',
  };
}

/** The bound stretch of this name. */
function boundTag(state: EditorState, name: string): HeldTag | undefined {
  return heldTags(state).find((held) => held.bound && held.name === name);
}

/** The bound stretch of this name when its text is not the value: the change and the effect that make it so. */
function boundChange(state: EditorState, bound: BoundValue): { change: ChangeSpec; effect: StateEffect<unknown> } | null {
  const tag = boundTag(state, bound.name);
  if (!tag || state.doc.sliceString(tag.from, tag.to) === bound.value) return null;
  return {
    change: { from: tag.from, to: tag.to, insert: bound.value },
    effect: setTagValue.of({ id: tag.id, from: tag.from, value: bound.value }),
  };
}

function sameBound(a: BoundValue | null, b: BoundValue | null): boolean {
  return a === b || (a !== null && b !== null && a.name === b.name && a.value === b.value);
}

/**
 * The value from outside as it is now (it changed, or the editor started over): the editor keeps it
 * for undo (boundFollowUp), and its bound stretch, while there, says it. Not in the undo history: undo
 * in the editor undoes what was done in the editor. null: nothing to change.
 *
 * The field wrote the value when it is not what the stretch says or, the stretch gone, not what the
 * field said before; a value that only follows what was typed in the stretch is not written. A write
 * is counted (writesField) and is a boundary in the undo history: what is typed right after it is not
 * joined with what was typed before it, or undoing the later would take the earlier with it. (An input
 * method's composing joins all the same; none goes on across a visit to the field.)
 */
export function boundSpec(state: EditorState, bound: BoundValue | null): TransactionSpec | null {
  const told = sameBound(state.field(boundField, false) ?? null, bound);
  const change = bound ? boundChange(state, bound) : null;
  if (told && !change) return null;
  const wrote = change !== null || (bound !== null && !boundTag(state, bound.name));
  return {
    ...(change && { changes: change.change }),
    effects: [...(told ? [] : [setBound.of(bound)]), ...(change ? [change.effect] : [])],
    annotations: wrote
      ? [Transaction.addToHistory.of(false), fieldWrite.of(true), isolateHistory.of('full')]
      : Transaction.addToHistory.of(false),
  };
}

/**
 * After the transactions of one dispatch that undid or redid a step, what keeps the bound stretch with
 * the value from outside. Not in the undo history. null: nothing to do.
 *
 * A step that reached the stretch, or put it back: the history puts the text around the stretch back
 * exactly and sets the stretch in its place among it (restoreTag, placeTag). What it leaves in that
 * place is not to be trusted: the changes it keeps were made to another text of the stretch when the
 * field wrote the value since, and what was written from outside (by the field, or here) may lie next
 * to the place, on the wrong side of text put back at the same spot (an empty stretch's value and a
 * space deleted before it, say). So the place is given the text it is to have (stepText), and what the
 * step left of the stretch's text outside the place goes. A step that took the stretch away again
 * (redo) likewise leaves none of its text; what the redo itself puts there stays.
 */
export function boundFollowUp(transactions: readonly Transaction[]): TransactionSpec | null {
  const first = transactions[0];
  const last = transactions.at(-1);
  const bound = last?.state.field(boundField, false);
  if (!first || !last || !bound) return null;
  if (!transactions.some(isStep)) return null;
  const was = boundTag(first.startState, bound.name);
  const now = boundTag(last.state, bound.name);
  const text = now && stepText(transactions, now.id, bound.value);
  if (now && text === undefined) return null;
  const left = was ? leftOutside(transactions, was, now) : [];
  const annotations = Transaction.addToHistory.of(false);
  if (!now || text === undefined) return left.length ? { changes: left, annotations } : null;
  const said = last.state.doc.sliceString(now.from, now.to) === text;
  if (said && !left.length) return null;
  const before = left.reduce((length, piece) => (piece.to <= now.from ? length + piece.to - piece.from : length), 0);
  return {
    changes: said ? left : [...left, { from: now.from, to: now.to, insert: text }],
    effects: setTagValue.of({ id: now.id, from: now.from - before, value: text }),
    annotations,
  };
}

/**
 * The text the bound stretch is to have after the step these transactions undo or redo: its text from
 * before the step (kept with its range by the earliest of the changes joined into the step, the last
 * here), unless the field wrote the value since; then, and when the step only put the stretch back,
 * the field's `value`. undefined: the step did not reach the stretch.
 */
function stepText(transactions: readonly Transaction[], id: number, value: string): string | undefined {
  const writes = transactions[0]!.startState.field(writesField, false) ?? 0;
  let text: string | undefined;
  for (const tr of transactions) {
    for (const effect of tr.effects) {
      if (effect.is(restoreTag) && effect.value.tag.id === id) text = value;
      else if (effect.is(placeTag) && effect.value.id === id)
        text = effect.value.writes < writes ? value : (effect.value.text ?? value);
    }
  }
  return text;
}

/**
 * What the transactions left of the text the stretch `was` had before them, outside the place it is in
 * `now` (anywhere, when it is gone). In the document after them.
 */
function leftOutside(transactions: readonly Transaction[], was: HeldTag, now: HeldTag | undefined): Array<{ from: number; to: number }> {
  const changes = transactions.map((tr) => tr.changes.desc).reduce((all, next) => all.composeDesc(next));
  const left: Array<{ from: number; to: number }> = [];
  changes.iterGaps((posA, posB, length) => {
    const from = posB + Math.max(posA, was.from) - posA;
    const to = posB + Math.min(posA + length, was.to) - posA;
    if (from >= to) return;
    if (!now) left.push({ from, to });
    else {
      if (from < now.from) left.push({ from, to: Math.min(to, now.from) });
      if (to > now.to) left.push({ from: Math.max(from, now.to), to });
    }
  });
  return left;
}

/**
 * The dispatch undid or redid a step and left the text and the stretches as they were: a step whose
 * changes were all to the bound stretch's text, from before its field wrote the value. The
 * editor takes the next step instead, so that the key does something (SessionPromptEditor). null: not
 * so. Only with a bound value: in the merge and rebase dialogs no step is skipped.
 */
export function idleStep(transactions: readonly Transaction[]): 'undo' | 'redo' | null {
  const first = transactions[0];
  const last = transactions.at(-1);
  if (!first || !last || !last.state.field(boundField, false)) return null;
  const step = first.isUserEvent('undo') ? 'undo' : first.isUserEvent('redo') ? 'redo' : null;
  if (!step || !last.state.doc.eq(first.startState.doc)) return null;
  const before = heldTags(first.startState);
  const after = heldTags(last.state);
  const same =
    before.length === after.length &&
    before.every((tag, index) => {
      const other = after[index]!;
      return tag.id === other.id && tag.from === other.from && tag.to === other.to && tag.expanded === other.expanded;
    });
  return same ? step : null;
}

/** 其余也改: the new value in the other places too, shown as text. */
export function spreadSpec(state: EditorState, spread: Spread): TransactionSpec {
  const tags = heldTags(state);
  const ids = spread.targets.flatMap(
    (target) =>
      tags.find((tag) => tag.from === target.from && tag.to === target.to && tag.name === target.name)?.id ?? [],
  );
  return { changes: spreadChanges(spread), effects: ids.map((id) => expandTag.of(id)), userEvent: 'input' };
}
