import { cn } from 'cn';
import type { ReactNode } from 'react';
import { ApiFault } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';

// What the blocks of the home page share: a heading with its count and a link at the right, the
// dashed box of nothing there, the grey placeholder while reading, and the fault of a read that failed;
// and how a readout brings a block into view.

/** The blocks a readout brings into view, by their element's id. */
export const HOME_BLOCK = { waiting: 'waiting', working: 'working', recent: 'recent' } as const;

/** A block brought into view stops under the sticky top bar (and the banners over it), a little below. */
export const BLOCK_TARGET = 'scroll-mt-[calc(var(--top-banners-height,0px)+env(safe-area-inset-top)+4.25rem)]';

/** Brings a block into view, its top under the top bar; at once for less motion. */
export function scrollToBlock(id: string) {
  const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  document.getElementById(id)?.scrollIntoView({ block: 'start', behavior: still ? 'auto' : 'smooth' });
}

/** A block of the home page: its region is its title; with an `id`, a readout brings it into view. */
export function HomeBlock({
  id,
  title,
  count,
  action,
  children,
  className,
}: {
  id?: string;
  title: string;
  count?: number;
  /** A link at the right of the heading (全部, 管理, 在 Workbench 看全部). */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section id={id} aria-label={title} className={cn('space-y-2.5', id && BLOCK_TARGET, className)}>
      <div className="flex min-h-6 items-center gap-2">
        <h2 className="text-sm font-bold text-muted-foreground">{title}</h2>
        {count !== undefined && <span className="text-sm font-bold text-muted-foreground tabular">{count}</span>}
        {action && <div className="ml-auto">{action}</div>}
      </div>
      {children}
    </section>
  );
}

/** A link in a heading, underlined as the mockups draw them. */
export const HEADING_LINK =
  'text-[0.8125rem] font-semibold underline decoration-input underline-offset-3 hover:decoration-foreground';

/** Nothing there: one dashed line, and what to do about it when there is something. */
export function EmptyBox({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-lg border border-dashed border-input px-3 py-3 text-sm text-muted-foreground">
      <p className="min-w-0 flex-1">{children}</p>
      {action}
    </div>
  );
}

/** Grey rows where a block's content will be, while it is read. */
export function BlockSkeleton({ rows = 2, height = 'h-14' }: { rows?: number; height?: string }) {
  return (
    <div className="space-y-2" aria-label="读取中">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className={cn('animate-pulse rounded-lg bg-muted', height)} />
      ))}
    </div>
  );
}

/** One of the three reads failed: its fault in its place, and 再试一次; the rest of the page stands. */
export function ReadFault({
  error,
  title,
  onRetry,
  retrying,
}: {
  error: unknown;
  title: string;
  onRetry: () => void;
  retrying: boolean;
}) {
  return (
    <ApiFault error={error} title={title}>
      <Button variant="secondary" onClick={onRetry} disabled={retrying}>
        {retrying ? '读取中…' : '再试一次'}
      </Button>
    </ApiFault>
  );
}

/** The dot between the parts of a line of facts, spaced as the mockups space it. */
export function Dot() {
  return <span className="mx-1">·</span>;
}
