import { MessageSquareText, Search } from 'lucide-react';
import { Dialog, Popover } from 'radix-ui';
import {
  Fragment,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { findMine, type MineFound, mineNote, type MyMessage } from '../../lib/coordinator-my-messages.ts';
import { dayLine, formatClock } from '../../lib/format.ts';
import { HoverTip } from './HoverTip.tsx';
import { ThreadToday } from './thread-time.tsx';

// 「我的消息」 (kb/docs/coordinator/ui/02-work.md「跳到我的消息」): what the user said and answered in the Thread,
// as far as it is read, to find one and go to it. Opened from the line under the input on the desktop, from the
// title menu on the phone. The desktop's rail (MessageRail.tsx) reads the same list.

export interface MineReading {
  list: readonly MyMessage[];
  /** Older entries are not read yet: the list says so and can read a page more. */
  older: boolean;
  onOlder?: () => void;
  onPick: (seq: number) => void;
  /** The row the user is on, for the rail to mark it too; null once the list closes. */
  onMark?: (seq: number | null) => void;
}

/** The words with the hits marked. */
function marked(text: string, hits: MineFound['hits']): ReactNode {
  if (hits.length === 0) return text;
  const parts: ReactNode[] = [];
  let from = 0;
  for (const [start, end] of hits) {
    parts.push(text.slice(from, start), <mark key={start}>{text.slice(start, end)}</mark>);
    from = end;
  }
  parts.push(text.slice(from));
  return parts;
}

/** The search, and the messages by day, the latest at the bottom and picked at first. */
function MineBody({
  list,
  older,
  onOlder,
  onPick,
  onMark,
  phone,
  head,
}: MineReading & { phone: boolean; head?: ReactNode }) {
  const today = useContext(ThreadToday);
  const [query, setQuery] = useState('');
  const found = findMine(list, query);
  const [picked, setPicked] = useState<number | null>(null);
  const at = found.findIndex(({ item }) => item.seq === picked);
  const index = at >= 0 ? at : found.length - 1;
  const current = found[index]?.item.seq ?? null;
  const listId = useId();
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    onMark?.(current);
  }, [current, onMark]);
  useEffect(() => () => onMark?.(null), [onMark]);
  // Opened, or the search changed: the latest in view.
  useLayoutEffect(() => {
    const node = body.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [query]);
  useLayoutEffect(() => {
    body.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [current]);
  const keys = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229 || found.length === 0) return;
    if (event.key === 'ArrowUp') setPicked(found[Math.max(0, index - 1)]!.item.seq);
    else if (event.key === 'ArrowDown') setPicked(found[Math.min(found.length - 1, index + 1)]!.item.seq);
    else if (event.key === 'Enter' && current !== null) onPick(current);
    else return;
    event.preventDefault();
  };
  const count = query.trim() ? `${found.length} / ${list.length} 条` : `${list.length} 条`;
  let day = '';
  return (
    <>
      {head ? (
        <div className="mine-head">
          {head}
          <span className="n">{count}</span>
        </div>
      ) : null}
      <label className="mine-find">
        <Search size={15} aria-hidden />
        <input
          type="search"
          value={query}
          placeholder="在我发过的消息里找"
          aria-label="在我发过的消息里找"
          aria-controls={listId}
          aria-activedescendant={current === null ? undefined : `${listId}-${current}`}
          autoFocus={!phone}
          onChange={(event) => {
            setQuery(event.target.value);
            setPicked(null);
          }}
          onKeyDown={keys}
        />
        {head ? null : <span className="n">{count}</span>}
      </label>
      <div ref={body} className="mine-body">
        {older ? (
          <p className="mine-old">
            更早的还没读到 ·{' '}
            <button type="button" className="lnk" onClick={onOlder}>
              往前读一页
            </button>
          </p>
        ) : null}
        <div id={listId} role="listbox" aria-label="我的消息">
          {found.map(({ item, hits }) => {
            const line = dayLine(item.at, today);
            const heading = line !== day ? line : null;
            day = line;
            const note = mineNote(item);
            return (
              <Fragment key={item.seq}>
                {heading ? (
                  <div className="mine-day" role="presentation">
                    {heading}
                  </div>
                ) : null}
                <div
                  id={`${listId}-${item.seq}`}
                  role="option"
                  aria-selected={item.seq === current}
                  className="mine-row"
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseMove={() => item.seq !== current && setPicked(item.seq)}
                  onClick={() => onPick(item.seq)}
                >
                  <time dateTime={item.at}>{formatClock(item.at)}</time>
                  <span className="mx">{item.text ? marked(item.text, hits) : '（只有附件）'}</span>
                  {note ? <span className="mm">{note}</span> : null}
                </div>
              </Fragment>
            );
          })}
        </div>
        {found.length === 0 ? (
          <p className="mine-empty">
            {list.length === 0 ? '还没有你发的消息。' : '没有找到。'}
            {older ? '只搜已经读到的消息，往前读一页能搜到更早的。' : ''}
          </p>
        ) : null}
      </div>
      {phone ? null : <p className="mine-foot">↑↓ 选择 · Enter 跳过去 · Esc 关闭</p>}
    </>
  );
}

/**
 * The desktop's: a button on the line under the input, left of 「添加附件」. Where the line has no room for the
 * commands' buttons it keeps only its icon and says its name on hover.
 */
export function MineButton({
  open,
  onOpenChange,
  anchor,
  ...props
}: MineReading & {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** What it rises above (the input, as Recap's does); else the button. */
  anchor?: RefObject<HTMLElement | null>;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const narrow = useNarrowLine(button);
  const pick = (seq: number) => {
    onOpenChange(false);
    props.onPick(seq);
  };
  const trigger = (
    <button ref={button} type="button" className="mine-btn" aria-label={narrow ? '我的消息' : undefined}>
      <MessageSquareText size={14} aria-hidden />
      <span className="t">我的消息</span>
    </button>
  );
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      {anchor ? <Popover.Anchor virtualRef={anchor as RefObject<HTMLElement>} /> : null}
      <Popover.Trigger asChild>
        {narrow ? (
          <HoverTip tip="我的消息" named>
            {trigger}
          </HoverTip>
        ) : (
          trigger
        )}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="end"
          sideOffset={10}
          collisionPadding={12}
          aria-label="我的消息"
          className="crd rc-pop mine-pop"
          onCloseAutoFocus={(event) => event.preventDefault()}
        >
          <MineBody {...props} onPick={pick} phone={false} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Whether the line under the input is as narrow as where the commands go into the 「命令」 menu (overview-card.css). */
function useNarrowLine(button: RefObject<HTMLElement | null>): boolean {
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const line = button.current?.parentElement;
    if (!line) return;
    const measure = () => setNarrow(line.clientWidth <= 370);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(line);
    return () => observer.disconnect();
  }, [button]);
  return narrow;
}

/** The phone's: from the title menu, rising from the bottom. The keyboard stays down until the search is tapped. */
export function MineSheet({ onClose, ...props }: MineReading & { onClose: () => void }) {
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/35" />
        <Dialog.Content
          aria-describedby={undefined}
          className="crd rc-pop sheet mine-pop"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement).focus({ preventScroll: true });
          }}
        >
          <MineBody
            {...props}
            phone
            head={
              <>
                <Dialog.Title className="mine-title">我的消息</Dialog.Title>
                <Dialog.Close className="mine-close">关闭</Dialog.Close>
              </>
            }
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
