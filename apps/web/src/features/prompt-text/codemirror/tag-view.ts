import { type EditorState, type Extension, Facet, Prec, RangeSet, StateEffect, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType, keymap } from '@codemirror/view';
import { type TagLabels, isParagraph, tagLabel, tagStats } from '@/lib/prompt-draft.ts';
import { type HeldTag, collapseTag, heldTags, removeTagAt, restoreSpec, tagsField } from './tags.ts';

// How the stretches show (Issue #100): a collapsed one as its tag, which replaces the value and
// cannot be entered (an atomic range: the cursor steps over it, backspace takes it whole); a long
// value on lines of its own as a block (name, length, first line); an expanded one as its text on
// touched enamel after a small head (its name, then 收起, or 已改 and 还原 once changed). Pressing a
// tag or a head's name asks the component for the hint.

export interface TagHandlers {
  /** A tag, or an expanded value's name, was pressed: show its hint by `dom`. */
  open: (id: number, dom: HTMLElement) => void;
}

const tagHandlers = Facet.define<TagHandlers, TagHandlers | null>({ combine: (values) => values[0] ?? null });

/** 「标签：名称 | 值」 */
export const setLabels = StateEffect.define<TagLabels>();
export const labelsField = StateField.define<TagLabels>({
  create: () => 'name',
  update: (labels, tr) => tr.effects.reduce((held, effect) => (effect.is(setLabels) ? effect.value : held), labels),
});

/** The tag whose hint is open, outlined. */
export const setOpenTag = StateEffect.define<number | null>();
const openTagField = StateField.define<number | null>({
  create: () => null,
  update: (open, tr) => tr.effects.reduce((held, effect) => (effect.is(setOpenTag) ? effect.value : held), open),
});

class TagWidget extends WidgetType {
  readonly tag: HeldTag;
  readonly label: string;
  readonly block: { meta: string; first: string } | null;
  readonly open: boolean;

  constructor(tag: HeldTag, label: string, block: { meta: string; first: string } | null, open: boolean) {
    super();
    this.tag = tag;
    this.label = label;
    this.block = block;
    this.open = open;
  }

  /** What the tag shows apart from being outlined: the same, the DOM stays and only its outline changes (updateDOM). */
  private get key(): string {
    return [this.tag.id, this.tag.name, this.tag.value, this.label, this.block?.meta, this.block?.first].join('\u0000');
  }

  eq(other: TagWidget): boolean {
    return other.key === this.key && other.open === this.open;
  }

  /** Kept, so a hint anchored on it stays where it is when it is outlined. */
  updateDOM(dom: HTMLElement): boolean {
    if (dom.dataset.key !== this.key) return false;
    dom.classList.toggle('cm-prompt-tag-open', this.open);
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const dom = document.createElement('span');
    const empty = this.tag.value === '';
    dom.className = [
      'cm-prompt-tag',
      empty && 'cm-prompt-tag-empty',
      this.block && 'cm-prompt-tag-block',
      this.open && 'cm-prompt-tag-open',
    ]
      .filter(Boolean)
      .join(' ');
    dom.dataset.tagId = String(this.tag.id);
    dom.dataset.key = this.key;
    if (this.block) {
      const head = append(dom, 'span', 'cm-prompt-tag-block-head');
      append(head, 'span', '', this.tag.name);
      append(head, 'span', 'cm-prompt-tag-meta', this.block.meta);
      append(dom, 'span', 'cm-prompt-tag-first', this.block.first);
    } else dom.textContent = this.label;
    asButton(dom, `变量 ${this.tag.name}${empty ? '，值为空' : ''}，点开看提示`, () =>
      view.state.facet(tagHandlers)?.open(this.tag.id, dom),
    );
    return dom;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

/** Before an expanded value: its name (the hint), then 收起, or 已改 and 还原 once the user changed it. */
class HeadWidget extends WidgetType {
  readonly tag: HeldTag;
  readonly edited: boolean;

  constructor(tag: HeldTag, edited: boolean) {
    super();
    this.tag = tag;
    this.edited = edited;
  }

  eq(other: HeadWidget): boolean {
    return other.tag.id === this.tag.id && other.tag.name === this.tag.name && other.edited === this.edited;
  }

  toDOM(view: EditorView): HTMLElement {
    const dom = document.createElement('span');
    dom.className = this.edited ? 'cm-prompt-head cm-prompt-head-edited' : 'cm-prompt-head';
    const name = append(dom, 'span', 'cm-prompt-head-name', this.tag.name);
    asButton(name, `变量 ${this.tag.name}，点开看提示`, () => view.state.facet(tagHandlers)?.open(this.tag.id, name));
    dom.append(this.edited ? ' · 已改 ' : ' ');
    const act = append(dom, 'button', '', this.edited ? '还原' : '收起');
    act.setAttribute('type', 'button');
    act.setAttribute('aria-label', this.edited ? `还原 ${this.tag.name} 并收起` : `收起 ${this.tag.name}`);
    act.addEventListener('mousedown', (event) => event.preventDefault());
    act.addEventListener('click', (event) => {
      event.preventDefault();
      const spec = this.edited ? restoreSpec(view.state, this.tag.id) : { effects: collapseTag.of(this.tag.id) };
      if (spec) view.dispatch(spec);
    });
    return dom;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function append(parent: HTMLElement, tag: string, className: string, text?: string): HTMLElement {
  const child = document.createElement(tag);
  if (className) child.className = className;
  if (text !== undefined) child.textContent = text;
  parent.append(child);
  return child;
}

/** A span that acts as a button: pressed, or Enter or Space while focused. It does not take the editor's focus or selection. */
export function asButton(dom: HTMLElement, label: string, press: () => void): void {
  dom.setAttribute('role', 'button');
  dom.setAttribute('tabindex', '0');
  dom.setAttribute('aria-label', label);
  dom.addEventListener('mousedown', (event) => event.preventDefault());
  dom.addEventListener('click', (event) => {
    event.preventDefault();
    press();
  });
  dom.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    press();
  });
}

function decorations(state: EditorState): DecorationSet {
  const labels = state.field(labelsField);
  const open = state.field(openTagField);
  const text = state.doc;
  const ranges = [];
  for (const tag of heldTags(state)) {
    if (tag.expanded) {
      const edited = text.sliceString(tag.from, tag.to) !== tag.value;
      ranges.push(Decoration.widget({ widget: new HeadWidget(tag, edited), side: -1 }).range(tag.from));
      if (tag.to > tag.from)
        ranges.push(
          Decoration.mark({ class: edited ? 'cm-prompt-value cm-prompt-value-edited' : 'cm-prompt-value' }).range(
            tag.from,
            tag.to,
          ),
        );
      continue;
    }
    const block = isParagraph(text.toString(), tag) ? paragraph(tag.value) : null;
    const widget = new TagWidget(tag, tagLabel(tag, labels), block, open === tag.id);
    ranges.push(
      tag.from === tag.to
        ? Decoration.widget({ widget, side: 1 }).range(tag.from)
        : Decoration.replace({ widget }).range(tag.from, tag.to),
    );
  }
  return Decoration.set(ranges, true);
}

/** A long value's block: how long it is, and its first line. */
function paragraph(value: string): { meta: string; first: string } {
  const { chars, lines } = tagStats(value);
  const first = value.split('\n').find((line) => line.trim() !== '') ?? '';
  return { meta: `${chars} 字 · ${lines} 行`, first };
}

/** The collapsed stretches with text: one character for the cursor and for deleting. */
function atomic(state: EditorState): RangeSet<Decoration> {
  const mark = Decoration.mark({});
  return RangeSet.of(
    heldTags(state)
      .filter((tag) => !tag.expanded && tag.to > tag.from)
      .map((tag) => mark.range(tag.from, tag.to)),
    true,
  );
}

/** Backspace and Delete next to a collapsed tag take it whole, an empty value's too. */
const tagKeys = Prec.high(
  keymap.of([
    { key: 'Backspace', run: (view) => removeNext(view, 'backward') },
    { key: 'Delete', run: (view) => removeNext(view, 'forward') },
  ]),
);

function removeNext(view: EditorView, direction: 'backward' | 'forward'): boolean {
  const { main } = view.state.selection;
  if (view.state.selection.ranges.length > 1 || !main.empty) return false;
  const spec = removeTagAt(view.state, main.head, direction);
  if (!spec) return false;
  view.dispatch(spec);
  return true;
}

/** Everything that shows the stretches of tags.ts. */
export function tagView(labels: TagLabels, handlers: TagHandlers): Extension {
  return [
    labelsField.init(() => labels),
    openTagField,
    tagHandlers.of(handlers),
    EditorView.decorations.compute(['doc', tagsField, labelsField, openTagField], decorations),
    EditorView.atomicRanges.of((view) => atomic(view.state)),
    tagKeys,
  ];
}
