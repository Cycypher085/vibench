// These sessions run through the real Dispatcher and its replica. Only the model process is fake.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Api } from '../api.ts';
import type { Run } from '../run.ts';

const MODEL = 'gpt-6.1-sol';

export function stubCodex(run: Run): string {
  const path = join(run.root, 'codex-stub.mjs');
  writeFileSync(path, `#!${process.execPath}
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';

const model = ${JSON.stringify(MODEL)};
const threadId = randomUUID();
const write = (message) => process.stdout.write(JSON.stringify(message) + '\\n');

for await (const line of createInterface({ input: process.stdin })) {
  const { method, id, params } = JSON.parse(line);
  if (id === undefined) continue;
  const result = (value) => write({ id, result: value });
  switch (method) {
    case 'initialize':
      result({ userAgent: 'hosted-test/0.1.0' });
      break;
    case 'getAuthStatus':
      result({ authMethod: 'chatgpt', authToken: null, requiresOpenaiAuth: true });
      break;
    case 'account/read':
      result({ account: { type: 'chatgpt' }, requiresOpenaiAuth: true });
      break;
    case 'model/list':
      result({ data: [{ model, displayName: 'Sol', isDefault: true, supportedReasoningEfforts: [{ reasoningEffort: 'low' }] }], nextCursor: null });
      break;
    case 'thread/start':
      result({ thread: { id: threadId }, model, modelProvider: 'openai', reasoningEffort: 'low', cwd: params.cwd });
      break;
    case 'turn/start': {
      const turn = { id: randomUUID(), status: 'inProgress' };
      write({ method: 'turn/started', params: { threadId, turn } });
      result({ turn });
      write({ method: 'turn/completed', params: { threadId, turn: { ...turn, status: 'completed' } } });
      break;
    }
    default:
      write({ id, error: { code: -32601, message: 'Unexpected Codex method: ' + method } });
  }
}
`, { mode: 0o755 });
  return path;
}

/** Start on separate projects so the ordinary exclusive launch path leaves both sessions alive. */
export async function seedRunningSessions(api: Api, run: Run, deviceId: string) {
  async function start(name: string, repo: string) {
    const project = await api.addProject(run.repo(repo), deviceId);
    const { issue, startError } = await api.createIssue(project.id, {
      title: name,
      description: `${name} 的第一条消息`,
      agent: 'codex',
      model: MODEL,
      effort: 'low',
      start: true,
    });
    if (startError || !issue.session) throw new Error(`Could not start ${name}: ${JSON.stringify(startError)}`);
    await api.waitForTurnEnd(issue.session.id);
    return { issue, session: issue.session };
  }

  const first = await start('甲会话', 'switch-first');
  const second = await start('乙会话', 'switch-second');
  // The UI switches between sessions on one Issue. Reparent only the fixture's business row.
  // The two device sessions, their replicas and all message delivery stay under the normal runtime.
  const db = new DatabaseSync(join(run.root, 'server.sqlite'));
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    const { changes } = db.prepare('UPDATE sessions SET issueId = ? WHERE id = ? AND issueId = ?').run(
      first.issue.id,
      second.session.id,
      second.issue.id,
    );
    if (changes !== 1) throw new Error('Could not attach the second hosted session');
  } finally {
    db.close();
  }
  return { issue: first.issue, first: first.session, second: second.session };
}
