import { MessagesSquare } from 'lucide-react';
import { Link } from 'react-router';
import { v1 } from '@/app/paths.ts';
import { useCategoryOf } from '@/app/signal-scheme.ts';
import { Lamp } from '@/components/panel.tsx';
import { Button } from '@/components/ui/button';
import type { Issue } from '@/lib/api/types.ts';
import { mainSessionStanding } from '@/lib/session-card.ts';
import { issueSessions } from '@/lib/session-state.ts';

/**
 * The bar at the bottom of the issue page on a phone, while the issue has a main session: how it
 * stands (`mainSessionStanding`: 等你回复 in the category's lamp, Agent 在工作, or its row's lamp and words), its number
 * and name below, and 打开会话, its session page. It keeps clear of the home indicator.
 */
export function MainSessionBar({ issue }: { issue: Issue }) {
  const { session } = issue.run;
  const standing = mainSessionStanding(issue, useCategoryOf());
  if (!session || !standing) return null;
  const number = issueSessions(issue).findIndex((held) => held.id === session.id) + 1;
  return (
    <section
      aria-label="主会话"
      data-lamp={standing.tone}
      className="flex shrink-0 items-center gap-2.5 border-t border-panel-edge bg-desk px-4 pt-2.5 pb-[max(0.875rem,env(safe-area-inset-bottom))]"
    >
      <Lamp tone={standing.tone} breathe={standing.breathe} size="lg" />
      <div className="flex min-w-0 flex-1 flex-col leading-snug">
        <span data-standing className="truncate text-[0.9375rem] font-bold">
          {standing.label}
        </span>
        <span className="truncate font-mono text-xs text-muted-foreground">
          {number > 0 && <span className="tabular opacity-80">#{number} </span>}
          {session.name}
        </span>
      </div>
      <Button asChild variant="secondary">
        <Link to={v1.issueSession(issue.id, session.id)}>
          <MessagesSquare />
          打开会话
        </Link>
      </Button>
    </section>
  );
}
