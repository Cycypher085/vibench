import { cn } from 'cn';
import { type ReactNode, useRef } from 'react';
import type { BlockKey } from '@/lib/issue-blocks.ts';
import type { SignalPaint } from '@/lib/signal-scheme.ts';
import { useBlockRegistration } from './block-nav.tsx';

/**
 * How a block of the issue column is framed. `paper`: a label standing on a sheet of Register Paper,
 * what every block is. `pending`: the same paper framed in the colour of its reason's category
 * (`signal`), the one block that waits on the user; inside it only what the Reporter said is tinted,
 * in the category's ground (PendingAction's `ReporterNote`). `history`: the activity, a label with a seam under it and the events
 * straight on the enamel, to be looked up, not handled; its label and its events at the sheets'
 * edges, not set in from them.
 */
export type SectionLook = 'paper' | 'pending' | 'history';

const LABEL: Record<SectionLook, string> = {
  // The label stands on the sheet: same ground, same edge, covering the sheet's edge beneath it.
  paper: '-mb-px border border-b-0 border-panel-edge bg-card px-3.5',
  pending: '-mb-0.5 border-2 border-b-0 border-s-edge bg-card px-[13px]',
  history: '',
};

const BODY: Record<SectionLook, string> = {
  paper: 'rounded-lg rounded-tl-none border border-panel-edge bg-card p-4',
  pending: 'rounded-lg rounded-tl-none border-2 border-s-edge bg-card p-4',
  history: 'border-t border-panel-edge pt-4',
};

/**
 * One block of the Workbench's issue column (the issue column plan「区块是标签＋纸面」): a label
 * standing out of the sheet, holding the block's mark (an icon, or the square of 待你处理's category),
 * its title and its count or reason (`note`), then the sheet with the block's content, whose own
 * actions go at its foot. Beside the label, off the sheet, only a remark or a switch of the view (`aside`: how long
 * it waited, 隐藏细节). The section is the region the block is read by: `title`, or `name` when the
 * title would clash with another region of the page (会话 is the session pane's, so the column's
 * sessions are 「Issue 的会话」). In the issue column it is listed in the header's block navigation
 * (`block`: which block, its name there when not `title`, its note, 待你处理's paint), with `data-block`.
 * No motion, no shadow.
 */
export function IssueSection({
  id,
  name,
  title,
  mark,
  note,
  aside,
  look = 'paper',
  signal = 'sig-neutral',
  bodyClassName,
  block,
  children,
}: {
  id?: string;
  name?: string;
  title: string;
  mark: ReactNode;
  note?: ReactNode;
  aside?: ReactNode;
  look?: SectionLook;
  /** The slot class (lib/signal-scheme.ts `slotClass`) a `pending` block is painted in; the neutral grey without one. */
  signal?: string;
  /** The content's own padding, when its rows run to the sheet's edges (the facts of the issue details). */
  bodyClassName?: string;
  /** The block navigation's entry: the key, its name when not the title, its note, its paint. */
  block?: { key: BlockKey; label?: string; note?: string; paint?: SignalPaint };
  children: ReactNode;
}) {
  const element = useRef<HTMLElement>(null);
  useBlockRegistration(block && { ...block, label: block.label ?? title }, mark, element);
  return (
    <section
      ref={element}
      id={id}
      aria-label={name ?? title}
      data-block={block?.key}
      data-look={look}
      className={cn('scroll-mt-4', look === 'history' && 'pt-2', look === 'pending' && signal)}
    >
      <div className="flex items-end gap-x-3">
        <h3
          className={cn(
            'relative z-[1] inline-flex h-[38px] min-w-0 items-center gap-2 rounded-t-lg leading-none',
            LABEL[look],
          )}
        >
          <span aria-hidden className="flex shrink-0 text-muted-foreground [&_svg]:size-4">
            {mark}
          </span>
          <span className="shrink-0 text-[0.9375rem] font-bold">{title}</span>
          {note !== undefined && note !== null && note !== false && (
            <span
              className={cn(
                'min-w-0 text-[0.8125rem] font-bold sm:truncate',
                look === 'pending' ? 'text-s-ink' : 'text-muted-foreground',
              )}
            >
              {note}
            </span>
          )}
        </h3>
        {aside && (
          <div className="ml-auto flex min-w-0 items-center justify-end gap-2 pb-1.5 text-[0.8125rem] text-muted-foreground">
            {aside}
          </div>
        )}
      </div>
      <div className={cn(BODY[look], bodyClassName)}>{children}</div>
    </section>
  );
}
