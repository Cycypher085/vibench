import { cn } from 'cn';
import { createContext, type ReactNode } from 'react';
import { DeadLink } from '@/components/DeadLink.tsx';
import type { Session } from '@/lib/api/types.ts';
import { formatClock, formatFull } from '@/lib/format.ts';
import { isLocalHref, LOCAL_LINK_HINT } from '@/lib/links.ts';

// What every entry of the register is built of.

/** The issue whose session the entries are of: a plan's card finds its version among the issue's items. */
export const IssueContext = createContext<string | undefined>(undefined);

/**
 * Why the session the entries are of can only be read (Session.readOnly), null when it takes input:
 * its questions and requests still waiting show what was asked, not the form or the buttons.
 */
export const SessionReadOnly = createContext<Session['readOnly']>(null);

export type Tint = 'user' | 'failed' | 'waiting';

const TINT: Record<Tint, string> = {
  user: 'bg-secondary',
  failed: 'bg-danger-ground',
  waiting: 'bg-accent',
};

/**
 * The node sits on the track in the left gutter, the content in the middle, the time in a
 * ruled column on the right: the clock only, the whole date and time on hover. A rule under every
 * line, as in a register book.
 */
export function Row({
  node,
  time,
  tint,
  children,
}: {
  node: ReactNode;
  time?: string;
  tint?: Tint;
  children: ReactNode;
}) {
  return (
    <li
      className={cn('relative grid grid-cols-[2rem_1fr_3rem] border-b border-rule last:border-b-0', tint && TINT[tint])}
    >
      <div className="relative z-10 flex h-9 items-center justify-center">{node}</div>
      <div className="min-w-0 py-2 pr-2">{children}</div>
      <div className="pt-2.5 pr-2.5 text-right">
        {time && (
          <time dateTime={time} title={formatFull(time)} className="font-mono text-[0.6875rem] text-muted-foreground tabular">
            {formatClock(time)}
          </time>
        )}
      </div>
    </li>
  );
}

/**
 * A link in markdown: an address opens in a new tab. A path (`isLocalHref`) is not a link here: the
 * browser would resolve it against this page, so it is words that say why they do not open.
 */
export function ExternalLink(props: React.ComponentProps<'a'>) {
  if (isLocalHref(props.href ?? '')) return <DeadLink hint={LOCAL_LINK_HINT}>{props.children}</DeadLink>;
  return <a {...props} target="_blank" rel="noreferrer noopener" />;
}

/** A sheet of the register: ruled paper with the track and the time column. */
export function Sheet({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <div className={cn('relative flex flex-col border-y border-panel-edge bg-card', className)}>
      <span
        aria-hidden
        className="pointer-events-none absolute top-0 bottom-0 left-[calc(1rem-1px)] z-[1] w-0.5 bg-track/60"
      />
      {/* The ruled time column. */}
      <span aria-hidden className="pointer-events-none absolute top-0 right-12 bottom-0 z-[1] w-px bg-rule" />
      {children}
    </div>
  );
}

/**
 * 你改过: a merge or rebase prompt the user changed for that one time (`edited`, Issue #100). A fact
 * about the message, so a rimmed tag after its line, not a plate or a lamp. On the turn's heading and
 * on the message's own row.
 */
export function EditedTag() {
  return (
    <span className="ml-1.5 inline-flex h-5 items-center rounded-sm border border-input px-1.5 align-[1px] text-xs leading-none font-semibold whitespace-nowrap text-muted-foreground">
      你改过
    </span>
  );
}
