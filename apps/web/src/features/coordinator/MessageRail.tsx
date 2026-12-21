import {
  type CSSProperties,
  type KeyboardEvent,
  memo,
  type RefObject,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { mineNote, type MyMessage, railSlots } from '../../lib/coordinator-my-messages.ts';
import { clockOn } from '../../lib/format.ts';
import { ThreadToday } from './thread-time.tsx';

// The desktop's rail of 「我的消息」 (kb/docs/coordinator/ui/02-work.md「跳到我的消息」): a tick for each thing the
// user said, top to bottom in order, on the right edge of the Thread. The ones in view are darker. The mouse
// magnifies them as a Dock does, with a preview beside; a press goes there. Sizes are measured (R10).

/** Room kept at the top for 「更早」. */
const OLDER_PX = 22;
/** How far from a tick the mouse still previews it. */
const NEAR_PX = 40;

interface Props {
  scroll: RefObject<HTMLElement | null>;
  list: readonly MyMessage[];
  /** Entries older than those read: 「更早」 shows, as it does for ticks left out for want of room. */
  older: boolean;
  /** Marked from the list as the user moves on it. */
  marked: number | null;
  onPick: (seq: number) => void;
  /** Opens the list. */
  onOlder: () => void;
}

export const MessageRail = memo(function MessageRail({ scroll, list, older, marked, onPick, onOlder }: Props) {
  const today = useContext(ThreadToday);
  const rail = useRef<HTMLElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState(0);
  const [gutter, setGutter] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const [hot, setHot] = useState(false);
  const [focus, setFocus] = useState<number | null>(null);
  useLayoutEffect(() => {
    const node = rail.current;
    const view = scroll.current;
    if (!node || !view) return;
    const measure = () => {
      setRoom(node.clientHeight - OLDER_PX);
      // A scroll bar that takes room has its width; one drawn over the content is thin.
      const bar = view.offsetWidth - view.clientWidth;
      setGutter(bar > 0 ? bar : 12);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    observer.observe(view);
    return () => observer.disconnect();
  }, [scroll]);
  const { slot, shown, more } = railSlots(list.length, room);
  const ticks = list.slice(list.length - shown);
  const seqs = ticks.map((item) => item.seq).join(' ');
  // The ones in view, as the scroll shows them.
  const [inView, setInView] = useState<ReadonlySet<number>>(new Set());
  useEffect(() => {
    const view = scroll.current;
    if (!view || !seqs) return;
    const seen = new Set<number>();
    const observer = new IntersectionObserver(
      (records) => {
        for (const record of records) {
          const seq = Number((record.target as HTMLElement).dataset.anchor);
          if (record.isIntersecting) seen.add(seq);
          else seen.delete(seq);
        }
        setInView(new Set(seen));
      },
      { root: view, rootMargin: '-8px 0px' },
    );
    for (const seq of seqs.split(' ')) {
      const entry = view.querySelector(`.th-entry[data-anchor="${seq}"]`);
      if (entry) observer.observe(entry);
    }
    return () => observer.disconnect();
    // `list` changes as the entries do: a message drawn anew (taken into a block) is another element.
  }, [scroll, seqs, list]);
  const nodes = () => [...(rail.current?.querySelectorAll<HTMLElement>('.tick') ?? [])];
  /** The ticks grow around `y`, the nearest most; the one near enough is previewed. Widths are set directly. */
  const magnify = (y: number) => {
    let best = -1;
    let far = Infinity;
    nodes().forEach((node, index) => {
      const box = node.getBoundingClientRect();
      const distance = Math.abs(box.top + box.height / 2 - y);
      node.style.setProperty('--w', `${(12 + 18 * Math.exp(-(distance * distance) / 450)).toFixed(1)}px`);
      if (distance < far) [best, far] = [index, distance];
    });
    setHot(true);
    setHover(far < NEAR_PX ? best : null);
  };
  const relax = () => {
    for (const node of nodes()) node.style.removeProperty('--w');
    setHot(false);
    setHover(null);
  };
  /** Magnified around tick `index`, as the keyboard reaches it. */
  const around = (index: number) => {
    const box = nodes()[index]?.getBoundingClientRect();
    if (box) magnify(box.top + box.height / 2);
  };
  const keys = (event: KeyboardEvent) => {
    const at = nodes().indexOf(document.activeElement as HTMLElement);
    if (at < 0 || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(ticks.length - 1, at + (event.key === 'ArrowUp' ? -1 : 1)));
    nodes()[next]?.focus();
  };
  const current = hover ?? (marked === null ? -1 : ticks.findIndex((item) => item.seq === marked));
  const previewed = hover === null ? null : ticks[hover];
  // The preview beside its tick, within the rail's height.
  useLayoutEffect(() => {
    const box = tip.current;
    const node = hover === null ? null : nodes()[hover];
    if (!box || !node || !rail.current) return;
    // Within the Thread's width, which the column's edge would cut.
    box.style.width = `${Math.min(300, (rail.current.parentElement?.clientWidth ?? 360) - 60)}px`;
    const height = rail.current.clientHeight;
    const centre = node.offsetTop + node.offsetHeight / 2;
    box.style.top = `${Math.min(Math.max(0, centre - box.offsetHeight / 2), height - box.offsetHeight)}px`;
  }, [hover, previewed]);
  if (list.length === 0 && !older) return null;
  const tabbable = focus !== null && focus < ticks.length ? focus : ticks.length - 1;
  return (
    <nav
      ref={rail}
      className={`rail${hot || marked !== null ? ' hot' : ''}`}
      aria-label="我的消息"
      style={{ right: gutter, '--slot': `${slot}px` } as CSSProperties}
      onPointerMove={(event) => event.pointerType === 'mouse' && magnify(event.clientY)}
      onPointerLeave={() => !rail.current?.contains(document.activeElement) && relax()}
      onBlur={(event) => !rail.current?.contains(event.relatedTarget as Node | null) && relax()}
      onKeyDown={keys}
      onClick={(event) => {
        if (event.target === rail.current && previewed) onPick(previewed.seq);
      }}
    >
      {more || older ? (
        <button type="button" className="older" aria-label="更早的消息：打开我的消息列表" onClick={onOlder}>
          更早
        </button>
      ) : (
        <span className="older" />
      )}
      {ticks.map((item, index) => (
        <button
          key={item.seq}
          type="button"
          tabIndex={index === tabbable ? 0 : -1}
          className={`tick${item.answer ? ' answer' : ''}${inView.has(item.seq) ? ' inview' : ''}${index === current ? ' cur' : ''}`}
          aria-label={`${item.answer ? '你的回答' : '你'} ${clockOn(item.at, today)}：${item.text.slice(0, 40) || mineNote(item)}`}
          onFocus={() => {
            setFocus(index);
            around(index);
          }}
          onClick={() => onPick(item.seq)}
        >
          <i />
        </button>
      ))}
      {previewed ? (
        <div ref={tip} className="rtip" aria-hidden="true">
          <div className="h">
            <b>{previewed.answer ? '你的回答' : '你'}</b>
            {clockOn(previewed.at, today)}
          </div>
          {previewed.text ? <div className="b">{previewed.text}</div> : null}
          {mineNote(previewed) ? <div className="m">{mineNote(previewed)}</div> : null}
        </div>
      ) : null}
    </nav>
  );
});
