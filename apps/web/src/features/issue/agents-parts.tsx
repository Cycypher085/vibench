import { ExternalLink } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';

// The pieces the groups of the Agents section share (SessionAgents.tsx): a group's heading and a
// link that opens in a new tab.

/** A group's heading at 14px 700 in Faded Ink behind a seam, the page it comes from at its right. */
export function GroupHeading({ id, title, link }: { id: string; title: string; link?: ReactNode }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-t border-panel-edge pt-4">
      <h3 id={id} className="text-sm font-bold text-muted-foreground">
        {title}
      </h3>
      {link}
    </div>
  );
}

/** A link opened in a new tab, so the form and what is unsaved in it stay. */
export function NewTabLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link
      to={to}
      target="_blank"
      rel="noopener noreferrer"
      className="shrink-0 text-[0.8125rem] font-semibold text-foreground underline decoration-input underline-offset-4 hover:decoration-foreground"
    >
      {children}
      <ExternalLink aria-hidden className="ml-0.5 inline size-3 align-[-0.0625rem]" />
      <span className="sr-only">（在新标签页打开）</span>
    </Link>
  );
}

/** The note under a heading or a field: 13px Faded Ink. */
export function Note({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="text-[0.8125rem] leading-relaxed text-muted-foreground">
      {children}
    </p>
  );
}
