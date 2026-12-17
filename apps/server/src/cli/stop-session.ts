import { realpathSync } from 'node:fs';
import { STOP_SESSION_TIMEOUT_MS, callManagement } from '../relay/rpc.ts';
import { relayStateDir } from '../relay/state.ts';

/** Online only: never opens/migrates a database or falls back to offline writes. */
export async function stopSession(sessionId: string, dbPath: string): Promise<{ sessionId: string }> {
  return await callManagement(relayStateDir({ ...process.env, VIBENCH_DB_PATH: dbPath }), {
    command: 'stop_session', sessionId, dbPath: realpathSync(dbPath),
  }, STOP_SESSION_TIMEOUT_MS) as { sessionId: string };
}
