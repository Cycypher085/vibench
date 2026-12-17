// The session note the server puts in the system instructions of every new session, with the
// default content of its prompt (kb/docs/server-api.md "会话说明"), composed by @vibench/prompts
// from what the issue and its sessions are: S18–S22 compare the note a session carries with it.
import { composeSessionNote } from '@vibench/prompts';

/** A session as the note lists it. */
export interface NotedSession {
  name: string;
  /** The title, or what is shown without one. */
  title: string;
  /** The path of its transcript, as its agent reported it. */
  transcript: string;
}

/** The note of a session of the issue in the project, after the sessions in `earlier` (it is numbered after them). */
export function sessionNote(
  project: { name: string },
  issue: { id: string; number: number; title: string },
  session: { name: string; title: string },
  earlier: NotedSession[],
  cli: string | null,
  planMode = false,
): string {
  // Every session of these checks runs on the one device: each earlier transcript is readable.
  return composeSessionNote({
    issue: { id: issue.id, number: issue.number, title: issue.title },
    project: { name: project.name },
    session: { name: session.name, title: session.title, prompt: '', deviceId: '' },
    earlier: earlier.map((held) => ({ name: held.name, title: held.title, prompt: '', transcriptPath: held.transcript, deviceId: '' })),
    cli,
    usage: { planMode },
  });
}
