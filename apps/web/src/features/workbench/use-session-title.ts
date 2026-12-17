import { useFirstMessage, useTimeline } from '@/app/queries.ts';
import type { Session } from '@/lib/api/types.ts';
import { isBlank } from '@/lib/forms.ts';
import { firstMessageOf, sessionTitle } from '@/lib/session-card.ts';

/**
 * What the session is said to do, for the session card and the top of the session pane (sessionTitle):
 * its title; without one its Goal; without either, the first line of its first message, read from the
 * session's start when the timeline held does not reach it (only then: a Goal needs no reading).
 * `known` is false while that is still being read.
 */
export function useSessionTitle(session: Session): { title: string | undefined; known: boolean } {
  const held = useTimeline(session.id).data;
  const saysItself = (session.title !== null && !isBlank(session.title)) || (session.goal !== null && !isBlank(session.goal));
  const read = useFirstMessage(session.id, !saysItself && held?.hasOlder === true);
  const first = held && !held.hasOlder ? firstMessageOf(held.items)?.text : (read.data ?? undefined);
  return {
    title: sessionTitle(session, first),
    known: saysItself || (held !== undefined && (!held.hasOlder || read.data !== undefined || read.isError)),
  };
}
