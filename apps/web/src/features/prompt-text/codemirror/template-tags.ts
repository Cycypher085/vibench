import { EditorState, type Extension, Facet, RangeSet } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  MatchDecorator,
  ViewPlugin,
  type ViewUpdate,
  WidgetType,
} from '@codemirror/view';
import { asButton } from './tag-view.ts';

// The prompts page's editor (Issue #100): it edits the template itself, whose variables are
// {{name}} text. A name the prompt knows shows as the same tag as in the dialogs, one character for
// the cursor and for deleting (undo brings it back, being text); typing a whole {{name}} turns it into
// one. A name it does not know stays text under a wavy red line. What is saved is the text.

/** {{name}}, spaces allowed inside the braces, as the server reads it (@vibench/prompts). */
const VARIABLE = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

export interface TemplateHandlers {
  /** A variable's tag was pressed: show its hint by `dom`. */
  open: (name: string, dom: HTMLElement) => void;
}

const templateConfig = Facet.define<
  { names: ReadonlySet<string>; handlers: TemplateHandlers },
  { names: ReadonlySet<string>; handlers: TemplateHandlers | null }
>({
  combine: (values) => values[0] ?? { names: new Set(), handlers: null },
});

class VariableWidget extends WidgetType {
  readonly name: string;

  constructor(name: string) {
    super();
    this.name = name;
  }

  eq(other: VariableWidget): boolean {
    return other.name === this.name;
  }

  toDOM(view: EditorView): HTMLElement {
    const dom = document.createElement('span');
    dom.className = 'cm-prompt-tag';
    dom.textContent = this.name;
    asButton(dom, `变量 ${this.name}，点开看说明`, () =>
      view.state.facet(templateConfig).handlers?.open(this.name, dom),
    );
    return dom;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

const variables = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    readonly decorator: MatchDecorator;

    constructor(view: EditorView) {
      const { names } = view.state.facet(templateConfig);
      this.decorator = new MatchDecorator({
        regexp: VARIABLE,
        decoration: (match) =>
          names.has(match[1]!)
            ? Decoration.replace({ widget: new VariableWidget(match[1]!) })
            : Decoration.mark({ class: 'cm-prompt-unknown' }),
      });
      this.decorations = this.decorator.createDeco(view);
    }

    update(update: ViewUpdate) {
      this.decorations = this.decorator.updateDeco(update, this.decorations);
    }
  },
  { decorations: (plugin) => plugin.decorations },
);

/** The known variables' tags: one character each for the cursor and for deleting. */
function atomic(view: EditorView): RangeSet<Decoration> {
  const ranges = [];
  const iterator = view.plugin(variables)?.decorations.iter();
  while (iterator?.value) {
    if (iterator.value.spec.widget) ranges.push(iterator.value.range(iterator.from, iterator.to));
    iterator.next();
  }
  return RangeSet.of(ranges);
}

/** The template's text exactly (only \n breaks lines), its known {{names}} as tags. */
export function templateExtensions(names: ReadonlySet<string>, handlers: TemplateHandlers): Extension {
  return [
    EditorState.lineSeparator.of('\n'),
    templateConfig.of({ names, handlers }),
    variables,
    EditorView.atomicRanges.of(atomic),
  ];
}

/** How many times the template has {{name}}. */
export function occurrences(content: string, name: string): number {
  return [...content.matchAll(VARIABLE)].filter((match) => match[1] === name).length;
}
