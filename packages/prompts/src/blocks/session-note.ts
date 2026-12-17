import { isBlank } from '../text.ts';

// Parts of the session note (会话说明, kb/docs/server-api.md "会话说明"): the line of each earlier
// session, the title shown for a session without one, and how the note joins the device or worktree
// instructions in the system instructions.

export const NO_EARLIER = 'None: this is the first session of the issue.';
export const ELSEWHERE = '(on another device, not readable from here)';
export const UNRECORDED = '(no transcript recorded)';
/** Characters of a Goal or first line shown in place of a missing title. */
const LINE_LIMIT = 100;

/** Line breaks of any kind: a Goal shown as a title shows each as a space. */
const LINE_BREAKS = /\r\n|[\r\n\u2028\u2029]/g;

/** An earlier session of the issue, as its line in the note shows it. */
export interface EarlierSession {
  name: string;
  title: string | null;
  /** What the user said the session is for (会话 Goal); absent or null for sessions without one. */
  goal?: string | null;
  prompt: string;
  transcriptPath: string | null;
  deviceId: string;
}

/** `#n name — title — transcript`, one line for each earlier session. */
export function earlierLine(session: EarlierSession, index: number, deviceId: string): string {
  const transcript =
    session.transcriptPath === null
      ? UNRECORDED
      : session.deviceId === deviceId
        ? session.transcriptPath
        : `${session.transcriptPath} ${ELSEWHERE}`;
  return `session #${index} ${session.name} — ${shownTitle(session)} — ${transcript}`;
}

/**
 * The title shown for a session, the same rule as the web's (kb/docs/server-api.md「name、title、source
 * 与回合数」): its title; without one its Goal as one line (each line break a space, the whitespace
 * around it left out); without either the first line of its first message that is not blank, cut at
 * the same line breaks (CRLF, LF, CR, U+2028, U+2029). A Goal or a line longer than LINE_LIMIT
 * characters is cut there, `…` after it.
 */
export function shownTitle(session: { title: string | null; goal?: string | null; prompt: string }): string {
  if (session.title !== null) return session.title;
  if (session.goal != null && !isBlank(session.goal)) return cut(session.goal.replace(LINE_BREAKS, ' ').trim());
  return cut(session.prompt.split(LINE_BREAKS).find((text) => !isBlank(text))?.trim() ?? '');
}

/** At most LINE_LIMIT characters, counted as seen (an emoji is one), `…` after them. */
function cut(text: string): string {
  const chars = [...text];
  return chars.length > LINE_LIMIT ? `${chars.slice(0, LINE_LIMIT).join('')}…` : text;
}

/**
 * The system instructions sent to the dispatcher: the device or worktree instructions, then the
 * session note, a blank line between them. undefined when the session has neither.
 */
export function joinAppend(systemAppend: string | null, sessionNote: string | null): string | undefined {
  const parts = [systemAppend, sessionNote].filter((part): part is string => part !== null);
  return parts.length ? parts.join('\n\n') : undefined;
}
