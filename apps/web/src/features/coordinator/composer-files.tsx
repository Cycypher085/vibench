import {
  type ClipboardEvent,
  type DragEvent,
  type FormEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { Plus } from 'lucide-react';
import { AttachmentPicker, AttachmentStrip } from '../attachments/AttachmentStrip.tsx';
import type { AttachmentDraft } from '../attachments/use-attachment-draft.ts';
import {
  classifyPaste,
  insertPlaceholders,
  MESSAGE_PLACE,
  pickedAttachments,
  removePlaceholders,
} from '../../lib/attachments.ts';
import { type ComposerDraft, sendHold } from '../../lib/coordinator-draft.ts';

// The files of an input on the Coordinator's page, the Router's and a Worker's session's alike
// (coordinator-interactions.md「附件」): pasted or dropped into the text, their placeholders where the
// caret is, or picked with 「添加附件」 under the input; the strip of tiles under the text, and what holds
// the words back while one is uploading or failed. On a phone (`row`) a round ＋ left of the input picks
// them and the tiles stand in one line above it. The draft holds the files (lib/coordinator-draft.ts);
// without `attachments` the input takes words only and all of this is absent.

type Selection = { start: number; end: number };

export interface ComposerFiles {
  /** The caret or selection the input last had: picked files go there, its end before it had one. */
  lastSelection: RefObject<Selection | null>;
  /** Notes where the caret is now. */
  remember: () => void;
  /** What was refused was for the words that now go: it says nothing about the next ones. */
  sent: () => void;
  /** Spread on the textarea. */
  fieldProps: {
    onPaste: (event: ClipboardEvent<HTMLTextAreaElement>) => void;
    onDragOver: (event: DragEvent<HTMLTextAreaElement>) => void;
    onDragLeave: () => void;
    onDrop: (event: DragEvent<HTMLTextAreaElement>) => void;
    style: { outline: string; outlineOffset: number; borderRadius: number } | undefined;
  };
  dragging: boolean;
  /** The tiles, what was refused and what holds the words back: under the text, or above it with `row`. */
  strip: ReactNode;
  /** 「＋ 添加附件」 and the count, for the line under the input. */
  picker: (className?: string) => ReactNode;
  /** A round ＋ (「加附件」) the size of the send button, for the left of a phone's input line. */
  iconPicker: ReactNode;
  /** The same selection and placeholder handling for an icon-only file button. */
  add: (files: File[]) => void;
}

/**
 * Spread on a draft's textarea: tells the draft while an input method is picking characters in it
 * (DraftStore.compose), so that nothing is put back under it.
 */
export function useComposition(begin: () => () => void) {
  const end = useRef<(() => void) | null>(null);
  const finish = () => {
    const done = end.current;
    end.current = null;
    // After the event: some browsers write the picked characters only then.
    if (done) setTimeout(done);
  };
  // An input that goes away has no end event.
  useEffect(
    () => () => {
      end.current?.();
      end.current = null;
    },
    [],
  );
  return {
    onCompositionStart: () => {
      const before = end.current;
      end.current = begin();
      before?.();
    },
    onCompositionEnd: finish,
    // Typed without the input method: it is done, whether or not the browser said so.
    onInput: (event: FormEvent<HTMLTextAreaElement>) => {
      if (!(event.nativeEvent as InputEvent).isComposing) finish();
    },
  };
}

export function useComposerFiles(
  field: RefObject<HTMLTextAreaElement | null>,
  draft: Pick<ComposerDraft, 'text' | 'attachments'> & Partial<Pick<ComposerDraft, 'sending'>>,
  onDraft: (text: string) => void,
  attachments: AttachmentDraft | undefined,
  /** `onCaret`: the caret was moved for words put in front of it. */
  options: { row?: boolean; onCaret?: (caret: number) => void } = {},
): ComposerFiles {
  const picking = useRef<HTMLInputElement>(null);
  const lastSelection = useRef<Selection | null>(null);
  const [refused, setRefused] = useState<{ name: string; reason: string }[]>([]);
  const [dragging, setDragging] = useState(false);
  const hold = sendHold(draft);
  // A send that failed puts its words back in front of what is being written: the caret stays in the
  // words it was in, where the browser would leave it at the end.
  const drawn = useRef(draft);
  const { onCaret } = options;
  useLayoutEffect(() => {
    const before = drawn.current;
    drawn.current = draft;
    const at = lastSelection.current;
    if (!before.sending || draft.sending || draft.text === before.text || !at) return;
    // Another draft shown in this input, not this one with its words back.
    if (!draft.text.startsWith(before.sending.text) || !draft.text.endsWith(before.text)) return;
    const moved = (offset: number) => draft.text.length - before.text.length + Math.min(offset, before.text.length);
    const selection = { start: moved(at.start), end: moved(at.end) };
    lastSelection.current = selection;
    onCaret?.(selection.start);
    if (document.activeElement === field.current) field.current?.setSelectionRange(selection.start, selection.end);
  }, [draft, field, onCaret]);
  const textNow = () => field.current?.value ?? draft.text;
  const currentSelection = () => {
    const at = field.current;
    return at ? { start: at.selectionStart, end: at.selectionEnd } : null;
  };
  /** Adds files, their placeholders where `selection` is (the text's end without one). */
  const addFiles = (files: File[], selection = lastSelection.current, focus = false) => {
    if (!attachments) return;
    const added = attachments.add(files);
    setRefused(added.refused);
    if (added.names.length === 0) return;
    const text = textNow();
    const inserted = insertPlaceholders(text, selection ?? { start: text.length, end: text.length }, added.names);
    onDraft(inserted.text);
    lastSelection.current = { start: inserted.caret, end: inserted.caret };
    const at = field.current;
    if (focus && at) requestAnimationFrame(() => at.setSelectionRange(inserted.caret, inserted.caret));
  };
  // Deck and the phone supply their own file inputs in place of AttachmentPicker.
  const addPicked = (files: File[]) => addFiles(pickedAttachments(files, navigator));
  const carriesFiles = (event: DragEvent) => attachments !== undefined && event.dataTransfer.types.includes('Files');
  const removeFile = (key: string) => {
    const name = attachments?.remove(key);
    if (name !== undefined) onDraft(removePlaceholders(textNow(), name));
  };
  const insertFile = (name: string) => {
    const text = textNow();
    const inserted = insertPlaceholders(text, lastSelection.current ?? { start: text.length, end: text.length }, [
      name,
    ]);
    onDraft(inserted.text);
    lastSelection.current = { start: inserted.caret, end: inserted.caret };
  };
  return {
    lastSelection,
    add: addPicked,
    remember: () => {
      const at = currentSelection();
      if (at) lastSelection.current = at;
    },
    sent: () => setRefused([]),
    dragging,
    fieldProps: {
      onPaste: (event) => {
        if (!attachments) return;
        const pasted = classifyPaste(event.clipboardData);
        if (pasted.length === 0) return;
        event.preventDefault();
        addFiles(pasted, currentSelection(), true);
      },
      onDragOver: (event) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        setDragging(true);
      },
      onDragLeave: () => setDragging(false),
      onDrop: (event) => {
        setDragging(false);
        if (!carriesFiles(event)) return;
        event.preventDefault();
        addFiles(Array.from(event.dataTransfer.files), currentSelection(), true);
      },
      style: dragging ? { outline: '2px solid var(--conn)', outlineOffset: 4, borderRadius: 4 } : undefined,
    },
    strip:
      attachments && (attachments.items.length > 0 || refused.length > 0) ? (
        <div className={options.row ? 'composer-files' : 'composer-files mt-2'}>
          <AttachmentStrip
            draft={attachments}
            description={draft.text}
            onAdd={(files) => addFiles(files)}
            onRemove={removeFile}
            onInsert={insertFile}
            refused={refused}
            place={MESSAGE_PLACE}
            compact
            row={options.row}
            picker={false}
          />
          {hold ? (
            <p role="status" className="mt-1 text-xs text-muted-foreground">
              {hold}
            </p>
          ) : null}
        </div>
      ) : null,
    picker: (className) =>
      attachments ? (
        <AttachmentPicker count={attachments.items.length} onAdd={(files) => addFiles(files)} className={className} />
      ) : null,
    iconPicker: attachments ? (
      <>
        <button
          type="button"
          className="mob-icon mob-attach"
          aria-label="加附件"
          onClick={() => picking.current?.click()}
        >
          <Plus size={20} aria-hidden />
        </button>
        <input
          ref={picking}
          type="file"
          multiple
          hidden
          aria-label="选择附件"
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            // The same file can be picked again later.
            event.target.value = '';
            if (files.length) addPicked(files);
          }}
        />
      </>
    ) : null,
  };
}
