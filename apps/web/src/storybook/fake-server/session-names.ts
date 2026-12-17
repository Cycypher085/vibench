import type { Issue, Session } from '@/lib/api/types.ts';
import { templateBase } from './session-templates.ts';
import type { Stage } from './stage.ts';

// The names the server gives sessions the user did not name (apps/server's sessions/session-names.ts):
// a new session's from its template, an automatic verification's or Code Review's from its kind, both
// numbered by how many of the issue's sessions are of that type. Execution, merge and rebase sessions
// keep the names they are made with.

/** The server's longest name (NAME_MAX), characters as seen. */
export const NAME_MAX = 24;

/**
 * The name for a session of this type (`type`: a template's id, or the kind of an automatic
 * follow-up, which is its built-in template's id too): the base of its template, numbered by how many
 * of the issue's sessions are of that type, past the names taken.
 */
export function nextName(stage: Stage, issue: Issue, type: string): string {
  const earlier = stage.sessionsOf(issue);
  const taken = new Set(earlier.map((session) => session.name));
  const base = templateBase(stage, type);
  for (let count = earlier.filter((session) => nameType(stage, session) === type).length; ; count++) {
    const name = numbered(base, count);
    if (!taken.has(name)) return name;
  }
}

/** The type a session is numbered by (the server's nameType): its template, else what its source or purpose says. */
export function nameType(stage: Stage, session: Session): string | null {
  const templateId = stage.world.sessionTemplateIds?.[session.id];
  if (templateId !== undefined) return templateId;
  if (session.source === 'verification' || session.source === 'review') return session.source;
  if (session.purpose === 'planning' || session.purpose === 'design') return session.purpose;
  return null;
}

/** base for the first, then base-1, base-2…, the base cut short so that the suffix fits in NAME_MAX. */
function numbered(base: string, count: number): string {
  if (count === 0) return base;
  const suffix = `-${count}`;
  return [...base].slice(0, NAME_MAX - suffix.length).join('') + suffix;
}
