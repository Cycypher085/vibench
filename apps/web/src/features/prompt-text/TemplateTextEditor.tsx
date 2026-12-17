import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { type Ref, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import type { PromptVariable } from '@/lib/api/types.ts';
import { insertVariable } from '@/lib/prompts.ts';
import { cn } from 'cn';
import { occurrences, templateExtensions } from './codemirror/template-tags.ts';
import { promptTheme } from './codemirror/theme.ts';
import { TagHint } from './TagHint.tsx';

// The prompts page's text box (Issue #100, kb/docs/web/prompts.md): the template itself, its known
// {{name}}s shown as tags that the cursor steps over and backspace takes whole, unknown ones under a
// wavy red line. Pressing a tag shows what the variable is and how many times the template has it.
// The content is the text, saved exactly as written; the variables' list puts one in where the
// cursor is (`insert`, through the handle).

export interface TemplateEditorHandle {
  /** {{name}} where the cursor is, in place of the selection; at the end until the box has been in focus. */
  insert: (name: string) => void;
}

export interface TemplateTextEditorProps {
  id: string;
  content: string;
  variables: PromptVariable[];
  onChange: (content: string) => void;
  label: string;
  invalid: boolean;
  readOnly: boolean;
  describedBy?: string;
  className?: string;
  handle?: Ref<TemplateEditorHandle>;
}

export function TemplateTextEditor(props: TemplateTextEditorProps) {
  const { content, variables, onChange, readOnly } = props;
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const reported = useRef(content);
  const changed = useRef(onChange);
  changed.current = onChange;
  const touched = useRef(false);
  const [hint, setHint] = useState<{ name: string; anchor: HTMLElement; width: number } | null>(null);
  const editable = useMemo(() => new Compartment(), []);
  const attributes = useMemo(() => new Compartment(), []);
  const names = useMemo(() => new Set(variables.map((variable) => variable.name)), [variables]);

  const openHint = useCallback((name: string, anchor: HTMLElement) => {
    setHint((open) => (open?.anchor === anchor ? null : { name, anchor, width: document.documentElement.clientWidth }));
  }, []);

  const contentAttributes = (): Record<string, string> => ({
    id: props.id,
    'aria-label': props.label,
    'aria-multiline': 'true',
    ...(props.invalid && { 'aria-invalid': 'true' }),
    ...(props.describedBy && { 'aria-describedby': props.describedBy }),
    spellcheck: 'false',
    autocapitalize: 'off',
    autocorrect: 'off',
  });

  useEffect(() => {
    const made = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: reported.current,
        extensions: [
          history(),
          keymap.of([...historyKeymap, ...defaultKeymap]),
          EditorView.lineWrapping,
          promptTheme,
          templateExtensions(names, { open: openHint }),
          editable.of([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
          attributes.of(EditorView.contentAttributes.of(contentAttributes())),
          EditorView.domEventHandlers({ focus: () => void (touched.current = true) }),
          EditorView.updateListener.of((update) => {
            if (!update.docChanged) return;
            reported.current = update.state.doc.toString();
            changed.current(reported.current);
          }),
        ],
      }),
    });
    view.current = made;
    return () => {
      made.destroy();
      view.current = null;
    };
  }, []);

  // Content from outside (restored to the default, saved elsewhere): the editor takes it, undo can bring back what it had.
  useEffect(() => {
    const held = view.current;
    if (!held || content === reported.current) return;
    reported.current = content;
    held.dispatch({ changes: { from: 0, to: held.state.doc.length, insert: content } });
  }, [content]);

  useEffect(() => {
    view.current?.dispatch({
      effects: [
        editable.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
        attributes.reconfigure(EditorView.contentAttributes.of(contentAttributes())),
      ],
    });
  }, [readOnly, props.id, props.label, props.invalid, props.describedBy]);

  useImperativeHandle(
    props.handle,
    () => ({
      insert: (name) => {
        const held = view.current;
        if (!held) {
          // Not loaded yet: at the end, as before the box was touched.
          changed.current(
            insertVariable(reported.current, reported.current.length, reported.current.length, name).content,
          );
          return;
        }
        const { from, to } = touched.current
          ? held.state.selection.main
          : { from: held.state.doc.length, to: held.state.doc.length };
        const variable = `{{${name}}}`;
        held.dispatch({
          changes: { from, to, insert: variable },
          selection: { anchor: from + variable.length },
          userEvent: 'input',
        });
        held.focus();
      },
    }),
    [],
  );

  const description = hint ? (variables.find((variable) => variable.name === hint.name)?.description ?? '') : '';
  return (
    <>
      <div
        ref={host}
        className={cn(
          'rounded-md border border-input bg-card px-3 py-2.5 shadow-[inset_0_1px_2px_oklch(0_0_0/0.08)] focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40',
          props.invalid && 'border-destructive ring-2 ring-destructive/20',
          readOnly && 'opacity-70',
          props.className,
        )}
      />
      {hint && (
        <TagHint
          name={hint.name}
          description={description}
          count={occurrences(content, hint.name)}
          where="这份模板"
          anchor={hint.anchor}
          width={hint.width}
          onClose={() => setHint(null)}
        />
      )}
    </>
  );
}
