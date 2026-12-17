import { appendFileSync } from 'node:fs';
import { history, redo, redoDepth, undo, undoDepth } from '@codemirror/commands';
import { type EditorState, Transaction, type TransactionSpec } from '@codemirror/state';
import { expect, it } from 'vitest';
import {
  boundFollowUp,
  boundSpec,
  collapseTag,
  draftOf,
  draftState,
  expandTag,
  heldTags,
  idleStep,
  removeTagAt,
} from '../src/features/prompt-text/codemirror/tags.ts';
import { GOAL_TAG, type NewSessionForm, goalDraft, newSessionRequest, promptEdited, withPrompt } from '../src/lib/new-session.ts';
import { type PromptDraft, draftFromSegments } from '../src/lib/prompt-draft.ts';

// Random sequences of edits, Goal box changes, undo and redo on the session prompt editor, run as the
// dialogs run them (the transactions the editor dispatches, no DOM), against a model of what undo and
// redo must give. The seeds are fixed, so a failure names a sequence that fails every time.
//
// The model keeps, for every step in the undo history, the state before it: the text left and right of
// the Goal's tag, the tag's text, every other tag's range, the tags' order, and how many times the Goal
// had been written in its box by then. Undo must give exactly that state back, except the Goal's text
// when the Goal was written in its box since: then it is the form's Goal. Redo likewise. What the
// editor writes by itself after an undo to keep the tag with the form is not the box writing. The
// history's depth must be the model's. Every step also: the tags are in order and inside the text; with
// the Goal's tag there, its text is the form's Goal; the request's goal and prompt are the form's Goal
// and the editor's text; a Goal written in its box leaves everything around the tag as it was, and what
// is typed right after it is a step of its own (steps come a tenth of a second or a second apart, by
// the time given to them, with the box written in between at any moment).
//
// More of them, as run before a change to codemirror/tags.ts or an upgrade of @codemirror/commands is
// taken: PROMPT_UNDO_SEEDS=2000 PROMPT_UNDO_STEPS=40 pnpm test test/prompt-undo-model.test.ts (about a
// minute). PROMPT_UNDO_OUT=<file> gets a line per starting draft and the sequences that failed;
// PROMPT_UNDO_START=<n> PROMPT_UNDO_SEED=<n> runs one of them.

const SEEDS = Number(process.env.PROMPT_UNDO_SEEDS ?? 25);
const STEPS = Number(process.env.PROMPT_UNDO_STEPS ?? 24);
const OUT = process.env.PROMPT_UNDO_OUT;
const ONLY_SEED = Number(process.env.PROMPT_UNDO_SEED ?? 0);
const ONLY_START = process.env.PROMPT_UNDO_START === undefined ? -1 : Number(process.env.PROMPT_UNDO_START);
const SELECTION = { agent: 'claude', model: 'claude-opus-5-5', effort: null } as const;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

/** The state as the model holds it. */
interface Snap {
  /** The text with the Goal's text taken out. */
  around: string;
  /** Where the Goal's tag is in `around`, and its text; null: no tag. */
  goal: { at: number; text: string } | null;
  /** The other tags, positions in `around`. */
  others: Array<{ name: string; from: number; to: number }>;
  /** The tags' names as they follow each other: positions do not say it for empty ones at one place. */
  order: string[];
  /** How many times the Goal was written in its box so far. */
  writes: number;
}

function snapOf(state: EditorState, writes: number): Snap {
  const text = state.doc.toString();
  const tags = heldTags(state);
  const goal = tags.find((tag) => tag.bound);
  const cut = goal ? goal.to - goal.from : 0;
  const at = (pos: number) => (goal && pos >= goal.to ? pos - cut : pos);
  return {
    around: goal ? text.slice(0, goal.from) + text.slice(goal.to) : text,
    goal: goal ? { at: goal.from, text: text.slice(goal.from, goal.to) } : null,
    others: tags.filter((tag) => !tag.bound).map((tag) => ({ name: tag.name, from: at(tag.from), to: at(tag.to) })),
    order: tags.map((tag) => tag.name),
    writes,
  };
}

const shown = (snap: Snap) => JSON.stringify({ around: snap.around, goal: snap.goal, others: snap.others, order: snap.order });
/** Everything but the Goal's text. */
const place = (snap: Snap) => JSON.stringify([snap.around, snap.goal?.at ?? null, snap.others, snap.order]);

/** What undoing (or redoing) to `kept` must give from `current`, the form's Goal being `value`. */
function restored(kept: Snap, current: Snap, value: string): Snap {
  if (!kept.goal) return { ...kept, writes: current.writes };
  const text = kept.writes < current.writes ? value : kept.goal.text;
  return { ...kept, goal: { at: kept.goal.at, text }, writes: current.writes };
}

/** A dialog's form and its editor, with the model of the editor's undo history. */
class Run {
  state: EditorState;
  form: NewSessionForm;
  now = 1_000_000;
  writes = 0;
  done: Snap[] = [];
  undone: Snap[] = [];
  log: string[] = [];
  /** Text was written from outside since the last step of the user's: that step and the next are not one. */
  written = false;
  readonly bound: boolean;

  /** `goal` undefined: a dialog without a Goal (merge, rebase), its editor not told any. */
  constructor(draft: PromptDraft, goal: string | undefined) {
    this.bound = goal !== undefined;
    this.form = { name: '', templateId: 'blank', goal: goal ?? '', ...withPrompt(draft) };
    this.state = draftState(draft, [history()]);
    this.tell();
    this.written = false;
  }

  get snap() {
    return snapOf(this.state, this.writes);
  }

  /** The form reads the editor's draft (SessionPromptEditor's onChange). */
  private report() {
    if (this.bound) this.form = { ...this.form, ...promptEdited(draftOf(this.state), this.form.goal) };
  }

  /** A transaction from outside the undo history. */
  private apply(spec: TransactionSpec): Transaction {
    const tr = this.state.update(spec);
    this.state = tr.state;
    if (tr.docChanged) {
      this.written = true;
      this.settle();
    }
    return tr;
  }

  /**
   * CodeMirror's history drops the steps on top that have no change left (typed and deleted again in
   * one step) when it maps them through text written from outside: the model drops them too, having
   * checked that the state before each is the state now.
   */
  private settle() {
    const now = this.snap;
    for (const [stack, depth] of [[this.done, undoDepth(this.state)], [this.undone, redoDepth(this.state)]] as const) {
      while (stack.length > depth && place(stack.at(-1)!) === place(now)) stack.pop();
    }
  }

  /** The editor is told the form's Goal (SessionPromptEditor's `bound`). */
  private tell() {
    if (!this.bound) return;
    const spec = boundSpec(this.state, { name: GOAL_TAG, value: this.form.goal ?? '' });
    if (!spec) return;
    this.apply(spec);
    this.report();
  }

  /** What holds after every step. */
  check() {
    const length = this.state.doc.length;
    let end = 0;
    for (const held of heldTags(this.state)) {
      expect(held.from >= end && held.from <= held.to && held.to <= length, `tags in order: ${shown(this.snap)}`).toBe(true);
      end = held.to;
    }
    expect(undoDepth(this.state), 'undo depth').toBe(this.done.length);
    expect(redoDepth(this.state), 'redo depth').toBe(this.undone.length);
    if (!this.bound) return;
    const tag = heldTags(this.state).find((held) => held.bound);
    if (tag) expect(this.state.doc.sliceString(tag.from, tag.to), 'the tag says the form').toBe(this.form.goal);
    const request = newSessionRequest(this.form, SELECTION, false, false);
    expect({ goal: request.goal, prompt: request.prompt }).toEqual({ goal: this.form.goal, prompt: this.state.doc.toString() });
  }

  /** A step of the user's in the editor; `quick` comes right after the one before and may be joined with it. */
  edit(spec: TransactionSpec, quick: boolean) {
    this.now += quick ? 100 : 1000;
    const before = this.snap;
    const depth = undoDepth(this.state);
    const tr = this.state.update({ ...spec, annotations: Transaction.time.of(this.now) });
    expect(boundFollowUp([tr]), 'nothing follows a step of the user').toBeNull();
    this.state = tr.state;
    const after = undoDepth(this.state);
    if (after === depth + 1) {
      this.done.push(before);
      this.undone = [];
      this.written = false;
    } else if (tr.docChanged) {
      expect(after, 'joined with the step before').toBe(depth);
      expect(this.written, 'no step is joined across text written from outside').toBe(false);
      this.undone = [];
    }
    this.report();
    this.tell();
  }

  /** The user writes the Goal in its box. */
  field(goal: string) {
    const before = this.snap;
    if (goal !== this.form.goal) this.writes++;
    this.form = { ...this.form, goal, goalWritten: true };
    this.tell();
    const after = this.snap;
    expect(place(after), 'the Goal written in its box leaves everything around the tag').toBe(place(before));
    if (after.goal) expect(after.goal.text).toBe(goal);
  }

  /** Undo or redo as the editor runs it (its dispatchTransactions): a step that changes nothing gives way to the next. */
  back(side: 'undo' | 'redo') {
    this.now += 1000;
    const [from, to] = side === 'undo' ? [this.done, this.undone] : [this.undone, this.done];
    const depthOf = side === 'undo' ? redoDepth : undoDepth;
    for (;;) {
      let step: Transaction | undefined;
      const ran = (side === 'undo' ? undo : redo)({ state: this.state, dispatch: (tr) => (step = tr) });
      if (!ran || !step) {
        expect(from.length, `nothing to ${side}`).toBe(0);
        break;
      }
      const current = this.snap;
      const kept = from.pop();
      expect(kept, `the model has a step to ${side}`).toBeDefined();
      const expected = restored(kept!, current, this.form.goal ?? '');
      const follow = boundFollowUp([step]);
      const depth = depthOf(this.state);
      this.state = step.state;
      // A step with no change left (all it did was to the Goal's text, replaced since) leaves nothing to take back.
      if (depthOf(this.state) > depth) to.push(current);
      else expect(step.changes.empty, 'a step with changes can be taken back').toBe(true);
      const all = [step];
      if (follow) all.push(this.apply(follow));
      // Taking a step off maps the ones under it through what was written from outside since.
      this.settle();
      const got = this.snap;
      this.log.push(`    ${side} → ${shown(got)}`);
      if (shown(got) !== shown(expected)) this.log.push(`    EXPECTED ${shown(expected)}`);
      expect(shown(got) === shown(expected), `${side} gives the state before the step`).toBe(true);
      const idle = idleStep(all);
      expect(idle !== null, 'a step that changed nothing is skipped, with a Goal').toBe(this.bound && shown(got) === shown(current));
      if (!idle) break;
    }
    this.written = true;
    this.report();
    this.tell();
  }
}

const TEXTS = ['q', '字', ' ', 'ab', '\n', 'x\ny'];
const GOALS = ['', 'g', 'newGoal', '多行\n目标', 'xyz', ' 前后有空白 '];
const KINDS = ['type', 'type', 'delete', 'delete', 'delete', 'replace', 'backspace', 'around', 'whole', 'expand', 'collapse', 'compose', 'all', 'undo', 'undo', 'undo', 'redo', 'redo'];

/** One random step; what it was, for the log. */
function step(run: Run, random: () => number): string {
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
  const state = run.state;
  const length = state.doc.length;
  const tags = heldTags(state);
  const tag = tags.length ? pick(tags) : undefined;
  const quick = random() < 0.5;
  const at = () => Math.floor(random() * (length + 1));
  /** At or next to a tag's edge, where what belongs to the tag is decided. */
  const near = () => {
    if (!tag) return at();
    const edge = random() < 0.5 ? tag.from : tag.to;
    return Math.max(0, Math.min(length, edge + pick([-2, -1, 0, 0, 1, 2])));
  };
  const range = () => {
    const from = random() < 0.7 ? near() : at();
    return { from, to: Math.min(length, from + pick([1, 1, 2, 3, 6])) };
  };
  const kind = pick(run.bound ? [...KINDS, 'field', 'field', 'field'] : KINDS);
  const pace = quick ? ' quick' : '';
  if (kind === 'type') {
    const pos = random() < 0.7 ? near() : at();
    const text = pick(TEXTS);
    run.edit({ changes: { from: pos, insert: text }, userEvent: 'input.type' }, quick);
    return `type ${JSON.stringify(text)} at ${pos}${pace}`;
  }
  if (kind === 'delete') {
    const { from, to } = range();
    if (from === to) return 'delete (nothing there)';
    run.edit({ changes: { from, to }, userEvent: 'delete.backward' }, quick);
    return `delete [${from},${to})${pace}`;
  }
  if (kind === 'replace') {
    const { from, to } = range();
    const text = pick(TEXTS);
    run.edit({ changes: { from, to, insert: text }, userEvent: 'input.type' }, quick);
    return `replace [${from},${to}) with ${JSON.stringify(text)}${pace}`;
  }
  if (kind === 'backspace') {
    const pos = tag ? tag.to : at();
    const spec = removeTagAt(state, pos, 'backward');
    if (!spec) return 'backspace (no collapsed tag there)';
    run.edit(spec, quick);
    return `backspace on the tag at ${pos}${pace}`;
  }
  if (kind === 'around' && tag) {
    const from = Math.max(0, tag.from - pick([0, 1, 1, 2]));
    const to = Math.min(length, tag.to + pick([0, 1, 1, 2]));
    if (from === to) return 'around (nothing there)';
    run.edit({ changes: { from, to }, userEvent: 'delete.backward' }, quick);
    return `delete around the tag [${from},${to})${pace}`;
  }
  if (kind === 'whole' && tag && tag.from < tag.to) {
    const text = pick(['', '新']);
    run.edit({ changes: { from: tag.from, to: tag.to, insert: text }, userEvent: text ? 'input.type' : 'delete' }, quick);
    return `the tag's text [${tag.from},${tag.to}) → ${JSON.stringify(text)}${pace}`;
  }
  if (kind === 'expand' && tag && !tag.expanded) {
    run.edit({ effects: expandTag.of(tag.id) }, false);
    return `expand ${tag.name}`;
  }
  if (kind === 'collapse' && tag?.expanded && (tag.bound || state.doc.sliceString(tag.from, tag.to) === tag.value)) {
    run.edit({ effects: collapseTag.of(tag.id) }, false);
    return `collapse ${tag.name}`;
  }
  if (kind === 'compose' && tag) {
    // As an input method: a letter at the tag's start, then it and what follows replaced.
    run.edit({ changes: { from: tag.from, insert: 'z' }, userEvent: 'input.type.compose.start' }, quick);
    const end = Math.min(run.state.doc.length, tag.from + 1 + pick([0, 1, tag.to - tag.from, tag.to - tag.from + 1]));
    const text = pick(['四字词语', '四字', 'zxyz']);
    run.edit({ changes: { from: tag.from, to: end, insert: text }, userEvent: 'input.type.compose' }, true);
    return `compose at ${tag.from}: z, then [${tag.from},${end}) → ${JSON.stringify(text)}${pace}`;
  }
  if (kind === 'all') {
    const text = pick(['', '只读这一段']);
    if (length === 0 && text === '') return 'all (nothing there)';
    run.edit({ changes: { from: 0, to: length, insert: text }, userEvent: text ? 'input.type' : 'delete' }, false);
    return `select all → ${JSON.stringify(text)}`;
  }
  if (kind === 'field') {
    const goal = pick(GOALS);
    run.field(goal);
    return `Goal box ${JSON.stringify(goal)}`;
  }
  if (kind === 'undo' || kind === 'redo') {
    run.back(kind);
    return kind;
  }
  return `${kind} (not now)`;
}

/** A draft to start from; `goal` undefined: no Goal, as the merge and rebase dialogs. */
interface Start {
  label: string;
  draft: PromptDraft;
  goal?: string;
}

const BODY = draftFromSegments([{ text: 'Fix ' }, { variable: 'issueTitle', value: '登录' }, { text: '.' }]);
const MERGE = draftFromSegments([
  { text: 'Merge ' },
  { variable: 'branch', value: 'vibench/7' },
  { text: ' into ' },
  { variable: 'target', value: 'master' },
  { text: '; notes: ' },
  { variable: 'extraRequirements', value: '' },
  { text: '\n' },
]);

function starts(): Start[] {
  const list: Start[] = [{ label: '合并提示词（没有 Goal）', draft: MERGE }];
  const bodies: Array<[string, PromptDraft]> = [
    ['正文带标签', BODY],
    ['没有正文', { text: '', tags: [] }],
    ['正文 abc', { text: 'abc', tags: [] }],
  ];
  for (const [name, body] of bodies) {
    for (const goal of ['xyz', '']) {
      for (const suffix of ['', '.end', '\n\n尾巴']) {
        for (const expanded of [false, true]) {
          const draft = goalDraft(body, goal, expanded);
          list.push({
            label: `${name}，Goal ${JSON.stringify(goal)}${expanded ? ' 展开' : ''}，后面 ${JSON.stringify(suffix)}`,
            draft: { text: `${draft.text}${suffix}`, tags: draft.tags },
            goal,
          });
        }
      }
    }
  }
  return list;
}

let sequences = 0;
let steps = 0;
let failures = 0;

for (const [index, start] of starts().entries()) {
  if (ONLY_START >= 0 && index !== ONLY_START) continue;
  it(`随机序列的撤销、重做都回到模型记下的状态：${start.label}`, () => {
    const failed: string[] = [];
    for (let seed = ONLY_SEED || 1; seed <= (ONLY_SEED || SEEDS); seed++) {
      const random = rng(seed * 7919 + index * 104729);
      const run = new Run(start.draft, start.goal);
      try {
        for (let n = 0; n < STEPS; n++) {
          const said = step(run, random);
          run.log.push(`${said}\n    → ${shown(run.snap)} form=${JSON.stringify(run.form.goal)}`);
          run.check();
          steps++;
        }
        // Then everything undone, and everything redone.
        while (run.done.length) {
          run.back('undo');
          run.check();
        }
        while (run.undone.length) {
          run.back('redo');
          run.check();
        }
      } catch (error) {
        failed.push(`start ${index} seed ${seed}: ${(error as Error).message.split('\n')[0]}\n${run.log.join('\n')}`);
      }
      sequences++;
    }
    failures += failed.length;
    if (OUT) appendFileSync(OUT, `${start.label}: failed ${failed.length}\n${failed.slice(0, 3).join('\n---\n')}${failed.length ? '\n=====\n' : ''}`);
    expect(failed.length, failed[0]).toBe(0);
  });
}

it('合计', () => {
  if (OUT) appendFileSync(OUT, `TOTAL sequences ${sequences}, steps ${steps}, failed ${failures}\n`);
  expect(failures).toBe(0);
});
