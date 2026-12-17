import { REWORK_SESSION_NAME } from '@vibench/prompts';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Tx } from '../db/client.ts';
import { type StoredSessionRequest, sessionTemplates, sessions } from '../db/schema.ts';
import type { SessionRow } from './views.ts';

// The name a session gets when the user leaves it to the server (kb/docs/server-api.md「新建会话」「name、
// title、source 与回合数」): the base of its template's type, numbered within the issue by how many
// sessions of that type it has (design, design-1, design-2…), skipping a name another session has. The
// sessions the Reporter's follow-ups add (verification, Code Review) are named the same way. A name is
// only shown: no rule looks at it.

/** The longest name (a new session's name, a template's sessionName): characters as seen, an emoji is one. */
const NAME_MAX = 24;

/** The base name of 空白 and of each built-in template: the template ids are their types. */
export const NAME_BASES = {
  blank: 'manual',
  planning: 'planning',
  design: 'design',
  rework: REWORK_SESSION_NAME,
  verification: 'verification',
  review: 'review',
} as const;

/** A name to work out in the transaction that makes the session: the next free one of type, from base. */
export interface AutoName {
  type: string;
  base: string;
}

/** What naming reads of a session already in the issue. */
export type NamedSession = Pick<SessionRow, 'name' | 'templateId' | 'source' | 'purpose'>;

/**
 * The type a session counts as when names are numbered: the template it was made from; for a session
 * made otherwise (an initial one, a follow-up, or one from before templates were kept) what its source or
 * purpose says: verification, review, planning, design. null when nothing says (an old session the
 * user added, an execution, a merge): its name is only kept free. A request's template and its kind or
 * purpose say the same (http/schemas.ts), so both ways of counting agree.
 */
export function nameType(session: Omit<NamedSession, 'name'>): string | null {
  if (session.templateId !== null) return session.templateId;
  if (session.source === 'verification' || session.source === 'review') return session.source;
  if (session.purpose === 'planning' || session.purpose === 'design') return session.purpose;
  return null;
}

/** The base of a template's names: a built-in one's, or the user's own template's sessionName; 空白's when that template is gone. */
export function templateBase(tx: Tx, userId: string, templateId: string): string {
  if (Object.hasOwn(NAME_BASES, templateId)) return NAME_BASES[templateId as keyof typeof NAME_BASES];
  const own = tx.select({ sessionName: sessionTemplates.sessionName }).from(sessionTemplates)
    .where(and(eq(sessionTemplates.id, templateId), eq(sessionTemplates.userId, userId))).get();
  return own?.sessionName ?? NAME_BASES.blank;
}

/** The issue's sessions as naming reads them: only what it looks at. */
export function namedSessions(tx: Tx, issueId: string): NamedSession[] {
  return tx.select({ name: sessions.name, templateId: sessions.templateId, source: sessions.source, purpose: sessions.purpose })
    .from(sessions)
    .where(and(eq(sessions.issueId, issueId), eq(sessions.role, 'coding')))
    .orderBy(asc(sessions.createdAt), asc(sql`rowid`))
    .all();
}

/** The next free name of the type among the issue's sessions: from as many as it has of that type, past the names taken. */
export function nextName(earlier: NamedSession[], { type, base }: AutoName): string {
  const taken = new Set(earlier.map((session) => session.name));
  for (let count = earlier.filter((session) => nameType(session) === type).length; ; count++) {
    const name = numbered(base, count);
    if (!taken.has(name)) return name;
  }
}

/** The name a queued request gives its session: the user's, or the one it would get now (taken names change until it is admitted). */
export function queuedName(earlier: NamedSession[], request: StoredSessionRequest): string {
  return request.name ?? nextName(earlier, autoNameOf(request));
}

/** What a request without a name is named by: its template's type, and the base kept when it was made. */
export function autoNameOf(request: Pick<StoredSessionRequest, 'templateId' | 'nameBase'>): AutoName {
  return { type: request.templateId ?? 'blank', base: request.nameBase ?? NAME_BASES.blank };
}

/** base for the first, then base-1, base-2…, the base cut short so that the suffix fits in NAME_MAX. */
function numbered(base: string, count: number): string {
  if (count === 0) return base;
  const suffix = `-${count}`;
  return [...base].slice(0, NAME_MAX - suffix.length).join('') + suffix;
}
