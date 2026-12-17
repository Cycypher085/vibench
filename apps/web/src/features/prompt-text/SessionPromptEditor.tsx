import { defaultKeymap, history, historyKeymap, redo, undo } from '@codemirror/commands';
import { Compartment, EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap, placeholder as placeholderText } from '@codemirror/view';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import type { PromptVariable } from '@/lib/api/types.ts';
import { type PromptDraft, type TagLabels, pendingSpread, readTagLabels, writeTagLabels } from '@/lib/prompt-draft.ts';
import { cn } from 'cn';
import { labelsField, setLabels, setOpenTag, tagView } from './codemirror/tag-view.ts';
import {
  type BoundValue,
  boundFollowUp,
  boundSpec,
  draftOf,
  draftState,
  expandTag,
  heldTags,
  idleStep,
  spreadSpec,
  tagsField,
} from './codemirror/tags.ts';
import { promptTheme } from './codemirror/theme.ts';
import { TagHint } from './TagHint.tsx';

// The editor of a session's first message in the merge, rebase and new-session dialogs (Issue #100,
// kb/docs/web/workbench.md「会话提示词编辑器」): the template's own text as text, each value the server
// filled in under its tag (codemirror/), expanded where the user wants to change it. Above it
// 「标签：名称 | 值」 and 「编辑 | 全文」; under it, once a variable was changed in one place, the offer to
// change its other places too. The text is what goes out, always.
//
// `value` is read as it mounts; then the editor reports each change (onChange) and the dialog holds
// the latest, so a remount under Suspense starts from it (kb/docs/reliability-checklist.md R9). A
// `value` that is not the one last reported (another template, 全部还原) replaces the editor's. A
// `bound` value does not: it goes into its tag's place, the rest of the editor kept (codemirror/tags.ts).

export interface SessionPromptEditorProps {
  value: PromptDraft;
  onChange: (draft: PromptDraft) => void;
  /** The variables' words for the hints. */
  variables: PromptVariable[];
  /** The field's name, for assistive technology and tests: 「合并提示词」, 「第一条消息」. */
  label: string;
  id?: string;
  autoFocus?: boolean;
  readOnly?: boolean;
  placeholder?: string;
  invalid?: boolean;
  describedBy?: string;
  className?: string;
  /**
   * A field of the dialog that a tag shows (the new-session form's Goal: the tag's name, the field's
   * value). Another value goes into the tag's place without the editor starting over, and not into its
   * undo history; undo putting the removed tag back puts in the field's value of then. The other way,
   * the tag's text comes back with onChange. The merge and rebase dialogs have none.
   */
  bound?: BoundValue;
}

/**
 * The user is not in a field: the editor, which loads after its dialog shows, may take the focus
 * (from the dialog, or from the button that opened it, still focused while the dialog mounts). Not
 * from a field the user went to meanwhile.
 */
function focusUnclaimed(): boolean {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement)) return true;
  const field =
    active instanceof HTMLInputElement ||
    active instanceof HTMLTextAreaElement ||
    active instanceof HTMLSelectElement ||
    active.isContentEditable;
  return !field;
}

/** The browser's localStorage, when it lets the page have it. */
function storage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function SessionPromptEditor(props: SessionPromptEditorProps) {
  const { value, onChange, variables, label, readOnly = false } = props;
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const spreadBar = useRef<HTMLParagraphElement>(null);
  const reported = useRef<PromptDraft>(value);
  const changed = useRef(onChange);
  changed.current = onChange;
  const [draft, setDraft] = useState<PromptDraft>(value);
  const [labels, setLabelsChoice] = useState<TagLabels>(() => readTagLabels(storage));
  const [showing, setShowing] = useState<'edit' | 'full'>('edit');
  const [hint, setHint] = useState<{ id: number; anchor: HTMLElement; width: number } | null>(null);
  const editable = useMemo(() => new Compartment(), []);
  const attributes = useMemo(() => new Compartment(), []);

  const openHint = useCallback((id: number, anchor: HTMLElement) => {
    const sheet = anchor.closest<HTMLElement>('[data-slot="sheet-content"]');
    setHint((open) =>
      open?.id === id ? null : { id, anchor, width: (sheet ?? document.documentElement).clientWidth },
    );
  }, []);
  const handlers = useMemo(() => ({ open: openHint }), [openHint]);

  const contentAttributes = (): Record<string, string> => ({
    'aria-label': label,
    'aria-multiline': 'true',
    ...(props.id && { id: props.id }),
    ...(props.invalid && { 'aria-invalid': 'true' }),
    ...(props.describedBy && { 'aria-describedby': props.describedBy }),
    spellcheck: 'false',
    autocapitalize: 'off',
    autocorrect: 'off',
  });

  const extensions = (labelsNow: TagLabels): Extension[] => [
    history(),
    keymap.of([...historyKeymap, ...defaultKeymap]),
    EditorView.lineWrapping,
    promptTheme,
    tagView(labelsNow, handlers),
    editable.of([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
    attributes.of(EditorView.contentAttributes.of(contentAttributes())),
    ...(props.placeholder ? [placeholderText(props.placeholder)] : []),
    // The 其余也改 bar stuck over the dialog's bottom edge: the cursor is kept above it.
    EditorView.scrollMargins.of(() => ({ bottom: spreadBar.current?.offsetHeight ?? 0 })),
    EditorView.updateListener.of((update) => {
      if (!update.docChanged && update.startState.field(tagsField) === update.state.field(tagsField)) return;
      const next = draftOf(update.state);
      reported.current = next;
      setDraft(next);
      changed.current(next);
    }),
  ];

  // Made once; what changes later is dispatched to it.
  useEffect(() => {
    const made = new EditorView({
      state: draftState(reported.current, extensions(labels)),
      parent: host.current!,
      // An undo or redo that reaches the bound tag: what keeps it with the field goes in the same
      // update, so onChange sees the field's value, not the one undo had. One that then changed
      // nothing (all it did was to the tag's text, which the field has replaced since) gives way to
      // the next step.
      dispatchTransactions: (transactions, editor) => {
        const follow = boundFollowUp(transactions);
        const all = follow ? [...transactions, transactions.at(-1)!.state.update(follow)] : transactions;
        editor.update(all);
        const idle = idleStep(all);
        if (idle) (idle === 'undo' ? undo : redo)(editor);
      },
    });
    view.current = made;
    if (props.autoFocus && focusUnclaimed()) made.focus();
    return () => {
      made.destroy();
      view.current = null;
    };
  }, []);

  // Another draft from outside: the editor starts over from it.
  useEffect(() => {
    const held = view.current;
    if (!held || (value.text === reported.current.text && value.tags === reported.current.tags)) return;
    reported.current = value;
    setDraft(value);
    setHint(null);
    held.setState(draftState(value, extensions(held.state.field(labelsField))));
  }, [value]);

  // The bound field's value, after starting over too: into its tag when the tag says something else.
  const boundName = props.bound?.name;
  const boundValue = props.bound?.value;
  useEffect(() => {
    const held = view.current;
    if (!held) return;
    const spec = boundSpec(held.state, boundName === undefined ? null : { name: boundName, value: boundValue ?? '' });
    if (spec) held.dispatch(spec);
  }, [value, boundName, boundValue]);

  useEffect(() => {
    view.current?.dispatch({
      effects: [
        editable.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]),
        attributes.reconfigure(EditorView.contentAttributes.of(contentAttributes())),
      ],
    });
  }, [readOnly, label, props.id, props.invalid, props.describedBy]);

  useEffect(() => {
    view.current?.dispatch({ effects: setOpenTag.of(hint?.id ?? null) });
  }, [hint]);

  const chooseLabels = (next: TagLabels) => {
    setLabelsChoice(next);
    writeTagLabels(storage, next);
    view.current?.dispatch({ effects: setLabels.of(next) });
  };

  const spread = pendingSpread(draft);
  const offering = spread !== null && showing === 'edit';
  // The bar came up over where the user is typing: the cursor moves out from under it.
  useLayoutEffect(() => {
    const editor = view.current;
    if (!offering || !editor?.hasFocus) return;
    editor.dispatch({ effects: EditorView.scrollIntoView(editor.state.selection.main.head, { y: 'nearest' }) });
  }, [offering]);

  const held = hint && view.current ? heldTags(view.current.state).find((tag) => tag.id === hint.id) : undefined;
  const expand = () => {
    const editor = view.current;
    if (!editor || !held) return;
    setHint(null);
    editor.dispatch({ effects: expandTag.of(held.id), selection: { anchor: held.to } });
    if (!readOnly) editor.focus();
  };
  const spreadAll = () => {
    const editor = view.current;
    if (editor && spread) editor.dispatch(spreadSpec(editor.state, spread));
  };

  return (
    <div className={cn('space-y-2', props.className)}>
      <div hidden={draft.tags.length === 0} className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[0.8125rem]">
        <span className="flex items-center gap-1.5">
          <span className="text-muted-foreground">标签</span>
          <ToggleGroup
            type="single"
            size="sm"
            variant="outline"
            spacing={0}
            value={labels}
            onValueChange={(next) => (next === 'name' || next === 'value') && chooseLabels(next)}
            aria-label="标签上写什么"
          >
            <ToggleGroupItem value="name">名称</ToggleGroupItem>
            <ToggleGroupItem value="value">值</ToggleGroupItem>
          </ToggleGroup>
        </span>
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          spacing={0}
          value={showing}
          onValueChange={(next) => (next === 'edit' || next === 'full') && setShowing(next)}
          aria-label="编辑还是看全文"
          className="ml-auto"
        >
          <ToggleGroupItem value="edit">编辑</ToggleGroupItem>
          <ToggleGroupItem value="full">全文</ToggleGroupItem>
        </ToggleGroup>
      </div>
      <div
        ref={host}
        hidden={showing === 'full'}
        className={cn(
          'max-h-[50dvh] min-h-40 overflow-y-auto rounded-md border border-input bg-card px-3 py-2.5 shadow-[inset_0_1px_2px_oklch(0_0_0/0.08)] focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/40',
          props.invalid && 'border-destructive ring-2 ring-destructive/20',
          readOnly && 'opacity-70',
        )}
      />
      {showing === 'full' && (
        <pre
          aria-label={`${label}全文`}
          className="max-h-[50dvh] min-h-40 overflow-auto rounded-md border border-input bg-secondary px-3 py-2.5 font-sans text-base leading-relaxed break-words whitespace-pre-wrap"
        >
          {draft.text}
        </pre>
      )}
      {/* Stuck to the bottom of the dialog's scroll while the editor reaches past it: on a phone the
          editor is taller than what shows, and the offer must be seen where the value was changed. A
          bar across the sheet, ruled off like the sheet's foot; the body's p-4 is undone on the sides
          and at the bottom (a sticky offset counts from inside the padding). */}
      {offering && (
        <p
          ref={spreadBar}
          className="sticky -bottom-4 z-[1] -mx-4 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-panel-edge bg-card px-4 py-2 text-[0.8125rem] leading-relaxed text-muted-foreground">
          <span>
            <code className="font-mono text-foreground">{spread.name}</code> 还有 {spread.targets.length} 处仍是{' '}
            <code className="font-mono">{spread.value || '空'}</code>
          </span>
          <button
            type="button"
            disabled={readOnly}
            onClick={spreadAll}
            className="rounded-sm text-foreground underline underline-offset-4 hover:bg-accent disabled:opacity-50"
          >
            其余 {spread.targets.length} 处也改成 {spread.next || '空'}
          </button>
        </p>
      )}
      {hint && held && (
        <TagHint
          name={held.name}
          description={variables.find((variable) => variable.name === held.name)?.description ?? ''}
          count={heldTags(view.current!.state).filter((tag) => tag.name === held.name).length}
          where="这条提示词"
          value={held.value}
          anchor={hint.anchor}
          width={hint.width}
          onExpand={readOnly ? undefined : expand}
          onClose={() => setHint(null)}
        />
      )}
    </div>
  );
}
