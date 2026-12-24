import { X } from 'lucide-react';
import { Fragment, type ReactNode, type RefObject, useEffect, useRef, useState } from 'react';
import {
  annotationHold,
  byFile,
  commentCount,
  inTextOrder,
  itemHold,
  type SentGroup,
  sentLabel,
  textHold,
} from '@/lib/coordinator-annotations.ts';
import { isBlank } from '@/lib/forms.ts';
import { HoverTip } from './HoverTip.tsx';
import { PhoneSheet } from './PhoneSheet.tsx';
import { useUnsavedWords } from './unsaved-words.ts';
import type { AnnotatedPassages, Annotating } from './use-annotating.ts';

// The comments on a version, 「意见」, and the box an annotation is written in (kb/docs/coordinator/ui/02-work.md
// 「写意见」): the words on the whole file first, then the annotations not sent, file by file, then what was sent. Beside
// the file on the desktop, in a sheet on the phone (ReviewViewer.tsx puts them there).

/** What the box is for: a passage, or an item of an acceptance page, which has no quote before the words. */
const BOXES = {
  passage: { label: '批注', placeholder: '写你对这段的意见，原样发出', hold: textHold },
  item: { label: '对这一项的意见', placeholder: '写你对这一项的意见，原样发出', hold: itemHold },
};

/** Writes the words of one annotation. ⌘↵ saves, Esc cancels (the viewer stays open for it, AnnotatedText.tsx). */
export function AnnotationEditor({
  on = 'passage',
  initial = '',
  hold,
  autoFocus,
  fresh,
  saveLabel,
  note,
  onSave,
  onCancel,
  onDelete,
  unsaved,
}: {
  on?: keyof typeof BOXES;
  initial?: string;
  /** Why nothing can be saved on this passage. */
  hold?: string;
  autoFocus?: boolean;
  /** On a passage just selected: whoever opens it gives it the focus (AnnotatedText.tsx). */
  fresh?: boolean;
  saveLabel: string;
  /** Said beside the buttons. */
  note?: string;
  onSave: (text: string) => void;
  onCancel: () => void;
  onDelete?: () => void;
  /** Keeps what is typed and not saved for whoever opened it, and starts from what it holds. */
  unsaved?: RefObject<string | null>;
}) {
  const [text, setText] = useState(() => unsaved?.current ?? initial);
  const field = useRef<HTMLTextAreaElement>(null);
  // On words already there, to go on writing after them.
  useEffect(() => field.current?.setSelectionRange(field.current.value.length, field.current.value.length), []);
  const box = BOXES[on];
  const held = hold ?? box.hold(text);
  const ready = !held && !isBlank(text);
  const save = () => ready && onSave(text);
  useUnsavedWords(() => {
    if (text === initial || isBlank(text)) return true;
    save();
    return ready;
  });
  return (
    <div className="an-editor">
      <textarea
        ref={field}
        aria-label={box.label}
        placeholder={box.placeholder}
        value={text}
        autoFocus={autoFocus}
        data-new={fresh || undefined}
        onChange={(event) => {
          setText(event.target.value);
          if (unsaved) unsaved.current = event.target.value === initial ? null : event.target.value;
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Escape') onCancel();
          if (event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
          event.preventDefault();
          save();
        }}
      />
      {held ? (
        <p className="an-hold" role="status">
          {held}
        </p>
      ) : null}
      <div className="an-bar">
        {onDelete ? (
          <button type="button" className="an-b danger" onClick={onDelete}>
            删除
          </button>
        ) : null}
        {note ? <span className="an-note">{note}</span> : null}
        <span className="an-grow" />
        <button type="button" className="an-b" onClick={onCancel}>
          取消
        </button>
        <button type="button" className="an-b solid" disabled={!ready} onClick={save}>
          {saveLabel}
        </button>
      </div>
    </div>
  );
}

export function Quote({ sent, children }: { sent?: boolean; children: string }) {
  return <blockquote className={`an-quote${sent ? ' sent' : ''}`}>{children}</blockquote>;
}

interface CommentsProps {
  annotating: Annotating;
  now: Date;
  /** The text of the version shown; null while it is not drawn, or has no passages. */
  text: AnnotatedPassages | null;
  /** To what a comment is on: an item of the page, a passage of the file shown or of another of the version. */
  goTo: (id: string, file: string | undefined) => void;
  /** ⌘↵ in the words on the whole file: with the one file it sends, else the comments are put away. */
  onDone: () => void;
  /** The message its LGTM went with, when that is what the user did last. */
  approvedBy: number | null;
}

/** What a comment is on: an item of the page, or a passage of a file. */
interface Point {
  id: string;
  /** The title of the item, or the passage. */
  quote: string;
  text: string;
  file?: string;
  item?: string;
}

/** What is written and not sent on the items of the page, or on one file. */
interface Part {
  on: 'item' | 'passage';
  file?: string;
  drafts: Point[];
}

/** Those with something written, and that of what is shown, which says how to write. */
function draftParts({ draft, items, file, passages, ended }: Annotating, titled: (item: string) => string): Part[] {
  const written = byFile(inTextOrder(draft.annotations));
  const here = passages && !written.some((each) => each.file === file) ? [{ file, annotations: [] }] : [];
  const files = [...written, ...here].toSorted((a, b) => ((a.file ?? '') < (b.file ?? '') ? -1 : 1));
  const parts: Part[] = [
    ...(items ? [{ on: 'item' as const, drafts: draft.items.map((said) => ({ ...said, quote: titled(said.item) })) }] : []),
    ...files.map(({ file, annotations }) => ({ on: 'passage' as const, file, drafts: annotations })),
  ];
  return parts.filter((part) => part.drafts.length > 0 || (!ended && part.file === file));
}

/** The words on the whole file, the annotations not sent, then what was sent, by message. */
function Comments({ annotating, now, text, goTo, onDone, approvedBy, phone }: CommentsProps & { phone: boolean }) {
  const { draft, sent, sentError, ended, focus, kept, file: shown, items } = annotating;
  const titled = (item: string) => items?.find(({ id }) => id === item)?.title ?? item;
  const parts = draftParts(annotating, titled);
  const first = parts.find(({ drafts }) => drafts.length > 0);
  const [editing, setEditing] = useState<string | null>(null);
  const wanted = useRef<HTMLElement>(null);
  const entry = focus?.entry;
  // Read after the list is there: gone to once it is.
  const there = sent.some((group) => group.entry === entry);
  useEffect(() => {
    if (there) wanted.current?.scrollIntoView({ block: 'start' });
  }, [there, entry]);
  const point = ({ id, quote, file, item }: Point) => (
    <button
      type="button"
      className="an-q"
      // Whether another file still says it is known once it is open.
      disabled={file === shown && (!text || text.unplaced.has(id))}
      aria-label={`${item ? '到页上这一项' : file ? `到 ${file} 里这一处` : '到正文里这一处'}：${quote}`}
      onClick={() => goTo(id, file)}
    >
      {quote}
    </button>
  );
  const nothing = commentCount(draft) === 0 && sent.length === 0 && !sentError;
  return (
    <>
      {ended ? <Ended nothing={nothing} words={draft.words} /> : <Overall annotating={annotating} onDone={onDone} />}
      {parts.map((part) => {
        const { on, file, drafts } = part;
        const kind = on === 'item' ? '意见' : '批注';
        const nth = (at: number) => `${file ? `${file} 的` : ''}第 ${at + 1} 条${kind}`;
        return (
          <section key={`${on} ${file ?? ''}`} className="an-group" aria-label={`没发的${kind}${file ? `：${file}` : ''}`}>
            <h4>
              {on === 'item' ? '对某一项的意见' : '批注'}{' '}
              {drafts.length > 0 ? <span className="n">{drafts.length}</span> : null}
              {part === first ? (
                <span className="sub">
                  {kept ? `没发，存在${phone ? '这台手机' : '这台设备'}的浏览器里` : '浏览器没存下来，关掉页面就没了'}
                </span>
              ) : null}
            </h4>
            {file ? <p className="file">{file}</p> : null}
            {drafts.length > 0 ? null : (
              <p className="none">
                {on === 'item'
                  ? '每一项下面都能提意见。没有内容可展开的，「提意见」在那一行的末尾。'
                  : phone
                    ? '长按选中正文里的一段文字，点「批注」，就能给那一段写。'
                    : '选中正文里的一段文字，就能给那一段写批注。'}
              </p>
            )}
            <ol>
              {drafts.map((held, at) => (
                <li key={held.id} data-annotation={held.id}>
                  <span className="num">{at + 1}</span>
                  {point(held)}
                  {editing === held.id ? (
                    <AnnotationEditor
                      on={on}
                      autoFocus
                      initial={held.text}
                      saveLabel="保存"
                      onSave={(said) => {
                        annotating.edit(held.id, said);
                        setEditing(null);
                      }}
                      onCancel={() => setEditing(null)}
                    />
                  ) : (
                    <>
                      <p className="said">{held.text}</p>
                      <div className="ops">
                        {ended ? null : (
                          <button
                            type="button"
                            aria-label={`修改${nth(at)}`}
                            disabled={draft.sending}
                            onClick={() => setEditing(held.id)}
                          >
                            修改
                          </button>
                        )}
                        <button
                          type="button"
                          aria-label={`删除${nth(at)}`}
                          disabled={draft.sending}
                          onClick={() => annotating.remove(held.id)}
                        >
                          删除
                        </button>
                      </div>
                    </>
                  )}
                </li>
              ))}
            </ol>
          </section>
        );
      })}
      {sent.map((group) => (
        <section
          key={group.entry}
          ref={group.entry === entry ? wanted : undefined}
          className={`an-group sent${group.entry === entry ? ' wanted' : ''}`}
          aria-label="已发的意见"
        >
          <h4>
            已发的 <span className="n">{group.whole.length + group.items.length + group.annotations.length}</span>
          </h4>
          <p className="when">
            {sentLabel(group.at, now)}
            {group.entry === approvedBy ? '，连同 LGTM' : ''}
            {annotating.onThread ? (
              <button type="button" onClick={() => annotating.onThread!(group.entry)}>
                在 Thread 里看
              </button>
            ) : null}
          </p>
          <Said group={group} titled={titled} point={point} />
        </section>
      ))}
      {sentError ? (
        <p className="an-lost" role="status">
          已发的意见没读出来：{sentError}
          <button type="button" onClick={annotating.onReadSent}>
            再读一次
          </button>
        </p>
      ) : null}
    </>
  );
}

/** What one message said: of the whole version, its items and the main file, then file by file, numbered through. */
function Said({
  group: { whole, items, annotations },
  titled,
  point,
}: {
  group: SentGroup;
  /** The title of an item. */
  titled: (item: string) => string;
  point: (of: Point) => ReactNode;
}) {
  const [main, along] = [annotations.filter(({ file }) => !file), annotations.filter(({ file }) => file)];
  const points: Point[] = [...items.map((said) => ({ ...said, quote: titled(said.item) })), ...main];
  const files = byFile(along);
  const listed = (these: readonly Point[], before: number) =>
    these.map((said, at) => (
      <li key={said.id} data-annotation={said.id}>
        <span className="num">{before + at + 1}</span>
        {point(said)}
        <p className="said">{said.text}</p>
      </li>
    ));
  return (
    <>
      <ol>
        {whole.map(({ id, text }, at) => (
          <li key={id}>
            <span className="num">{at + 1}</span>
            <span className="whole">整体意见</span>
            <p className="said">{text}</p>
          </li>
        ))}
        {listed(points, whole.length)}
      </ol>
      {files.map(({ file, annotations: its }, nth) => (
        <Fragment key={file}>
          <p className="file">{file}</p>
          <ol>
            {listed(
              its,
              files.slice(0, nth).reduce((sum, each) => sum + each.annotations.length, whole.length + points.length),
            )}
          </ol>
        </Fragment>
      ))}
    </>
  );
}

/** The words on the whole file. `data-overall`: 写意见 gives it the focus within the press (ReviewViewer.tsx). */
function Overall({ annotating, onDone }: { annotating: Annotating; onDone: () => void }) {
  const { draft, kept, items } = annotating;
  const hold = annotationHold(draft.words);
  const lost = !kept && !isBlank(draft.words);
  return (
    <section className="an-group whole-file" aria-label="整体意见">
      <h4>
        整体意见<span className="sub">可不填，原样发给 Coordinator</span>
      </h4>
      <textarea
        aria-label="整体意见"
        placeholder={items ? '对整页的意见' : '对整份文件的意见'}
        data-overall
        value={draft.words}
        disabled={draft.sending}
        onChange={(event) => annotating.write(event.target.value)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || event.key !== 'Enter' || !(event.metaKey || event.ctrlKey)) return;
          event.preventDefault();
          onDone();
        }}
      />
      {hold || lost ? (
        <p className="an-hold" role="status">
          {hold ?? '浏览器没存下来，关掉页面就没了'}
        </p>
      ) : null}
    </section>
  );
}

function Ended({ nothing, words }: { nothing: boolean; words: string }) {
  if (nothing) return <p className="an-empty">这一版没有意见</p>;
  return isBlank(words) ? null : (
    <section className="an-group whole-file" aria-label="整体意见">
      <h4>
        整体意见<span className="sub">没发</span>
      </h4>
      <p className="said">{words}</p>
    </section>
  );
}

/** Beside the file, on the desktop. */
export function CommentPanel(props: CommentsProps) {
  const { annotating } = props;
  return (
    <aside className="an an-side" aria-label="意见" data-annotation-ui>
      <div className="an-head">
        意见 <span className="sub">{annotating.artifact}</span>
        <HoverTip tip="收起">
          <button type="button" aria-label="收起意见" onClick={() => annotating.setPanel(false)}>
            <X size={15} aria-hidden />
          </button>
        </HoverTip>
      </div>
      <Comments {...props} phone={false} />
    </aside>
  );
}

/** Over the file, on the phone. `typing`: opened to write. Sending is the bar's under the file (ReviewSend.tsx). */
export function CommentSheet({
  open,
  typing,
  onClose,
  ...props
}: CommentsProps & { open: boolean; typing: boolean; onClose: () => void }) {
  const { annotating } = props;
  const goTo = (id: string, file: string | undefined) => {
    onClose();
    props.goTo(id, file);
  };
  return (
    <PhoneSheet
      title="意见"
      sub={annotating.artifact}
      open={open}
      onClose={onClose}
      typing={typing}
      foot={
        annotating.ended ? undefined : (
          <button type="button" className="rv-b solid" onClick={onClose}>
            好了
          </button>
        )
      }
    >
      <Comments {...props} goTo={goTo} phone />
    </PhoneSheet>
  );
}
