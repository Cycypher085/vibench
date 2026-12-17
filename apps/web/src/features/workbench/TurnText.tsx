import { cn } from 'cn';
import { useLayoutEffect, useRef, useState } from 'react';
import { LazyMarkdown } from '@/components/LazyMarkdown.tsx';
import { EditedTag } from '@/features/timeline/parts.tsx';
import { messageOriginNote } from '@/lib/activities.ts';
import type { AssistantTextItem, UserMessageItem } from '@/lib/api/types.ts';
import { openingLine, replyPreview } from '@/lib/turns.ts';

/** Measure the folded text in the actual column, including after a pane resize. */
export function TurnText({
  item,
  open,
  toggle,
}: {
  item: UserMessageItem | AssistantTextItem;
  open: boolean;
  toggle: (button: HTMLElement) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const preview = useRef<HTMLSpanElement>(null);
  const [clipped, setClipped] = useState(false);
  const opening = item.kind === 'user_message';
  const origin = opening && messageOriginNote(item.origin);
  const text = opening
    ? origin
      ? replyPreview(item.text).replace(/\s+/g, ' ')
      : openingLine(item.text)
    : replyPreview(item.text);
  useLayoutEffect(() => {
    if (!container.current || open) return;
    const measure = () => {
      const node = preview.current;
      if (node && node.clientWidth)
        setClipped(node.scrollWidth > node.clientWidth + 1 || node.scrollHeight > node.clientHeight + 1);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container.current);
    return () => observer.disconnect();
  }, [text, open]);
  const expandable =
    open || clipped || (opening && (origin ? item.text !== text : item.text !== openingLine(item.text)));
  const name = opening ? '消息' : '回答';
  const caption = opening && (
    <span className="flex min-w-0 items-baseline gap-2 text-xs text-muted-foreground">
      <span className="min-w-0 flex-1">
        {origin ? origin.text : <b className="text-foreground">你</b>}
        {item.edited && <EditedTag />}
      </span>
      <span className="shrink-0 font-mono tabular">{Array.from(item.text).length} 字</span>
    </span>
  );
  const line = (
    <span
      ref={preview}
      className={cn('min-w-0 wrap-anywhere', opening ? 'block truncate' : 'line-clamp-3 whitespace-pre-wrap')}
      data-turn-opening={opening || undefined}
      data-reply-preview={!opening || undefined}
    >
      {text}
    </span>
  );
  const folded =
    opening && !origin ? (
      <span className="flex items-baseline gap-2">
        <b className="text-xs">你</b>
        <span className="min-w-0 flex-1">{line}</span>
        <small className="shrink-0 font-mono text-muted-foreground">{Array.from(item.text).length} 字</small>
      </span>
    ) : (
      <>
        {caption}
        {line}
      </>
    );
  const buttonClass =
    'block min-h-10 w-full rounded-sm text-left text-sm leading-relaxed hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring sm:min-h-7';
  return (
    <div ref={container} data-turn-text={opening ? 'opening' : 'reply'} className="text-sm leading-relaxed">
      {open ? (
        <>
          {caption}
          {origin && <p className="my-1 text-xs text-muted-foreground">发给 Agent 的原文</p>}
          {opening ? (
            <p className="whitespace-pre-wrap wrap-anywhere">{item.text}</p>
          ) : (
            <div className="md">
              <LazyMarkdown text={item.text} />
            </div>
          )}
          <button
            type="button"
            aria-expanded
            className={buttonClass + ' text-xs font-semibold text-muted-foreground'}
            onClick={(e) => toggle(e.currentTarget)}
          >
            收起{name}
          </button>
        </>
      ) : expandable ? (
        <button
          type="button"
          aria-expanded={false}
          aria-label={'展开' + name}
          className={buttonClass}
          onClick={(e) => toggle(e.currentTarget)}
        >
          {folded}
          {!opening && <span className="text-xs font-semibold text-muted-foreground">展开全文</span>}
        </button>
      ) : (
        folded
      )}
    </div>
  );
}
