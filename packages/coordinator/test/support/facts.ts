import type { SessionsApi, SessionState } from '@vibench/sessions';

/**
 * What the sessions package says of a session, changed for a test: get and states alike, since the package's
 * reads take either. Returns the way back.
 */
export function changeFacts(
  sessions: SessionsApi,
  change: (facts: SessionState, sessionId: string) => Partial<SessionState>,
): () => void {
  const { get, states } = sessions;
  const changed = (facts: SessionState): SessionState => ({ ...facts, ...change(facts, facts.id) });
  sessions.get = (sessionId, tx) => {
    const facts = get(sessionId, tx);
    return facts && changed(facts);
  };
  sessions.states = (sessionIds, tx) =>
    new Map([...states(sessionIds, tx)].map(([sessionId, facts]) => [sessionId, changed(facts)]));
  return () => Object.assign(sessions, { get, states });
}
