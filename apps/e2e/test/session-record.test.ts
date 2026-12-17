import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import { Api } from '../src/api.ts';

it('reads native record metadata and starts from the session replica', async () => {
  const root = mkdtempSync(join(tmpdir(), 'vibench-session-record-'));
  try {
    const db = new DatabaseSync(join(root, 'server.sqlite'));
    db.exec(`
      CREATE TABLE as_replica_sessions (id TEXT, agent_session_id TEXT, transcript_path TEXT, launch TEXT);
      CREATE TABLE as_replica_outbox (id INTEGER, session_id TEXT, kind TEXT, payload TEXT);
      INSERT INTO as_replica_sessions VALUES ('as_1', 'native', '/tmp/native.jsonl', '{}');
      INSERT INTO as_replica_outbox VALUES
        (1, 'as_1', 'started', '{"agentSessionId":"native"}'),
        (2, 'as_2', 'started', '{"agentSessionId":"other"}'),
        (3, 'as_1', 'recovered', '{}'),
        (4, 'as_1', 'turn_ended', '{}');
    `);
    db.close();
    const api = new Api('http://localhost', root);
    expect(await api.sessionRecord('as_1')).toEqual({
      agentSessionId: 'native',
      transcriptPath: '/tmp/native.jsonl',
      starts: ['native', null],
      launch: {},
    });
    expect(await api.sessionRecord('missing')).toBeUndefined();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
