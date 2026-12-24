// node packages/coordinator/scripts/dump-tools.ts <output.json>
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import { createSessions } from '@vibench/sessions';
import { FakeRunner } from '@vibench/sessions/testing';
import { createCoordinators } from '../src/index.ts';
import { memoryDb } from '../test/support/db.ts';

const output = process.argv[2];
if (!output) throw new Error('usage: dump-tools.ts <output.json>');

const { db, client } = await memoryDb();
const now = () => new Date();
const runner = new FakeRunner();
const sessions = createSessions({
  db,
  now,
  newId: () => `as_${randomUUID()}`,
  newUuid: randomUUID,
  secret: 'dump-tools',
  runner,
  serverUrl: () => 'http://127.0.0.1:4620',
  claudeBlocked: () => false,
  recordQuota: () => {},
  declineRequest: () => ({}),
  codexDeclined: () => '',
});
const coordinators = createCoordinators({
  db,
  now,
  timeZone: () => 'UTC',
  newId: () => 'crd_dump_tools',
  random: () => 0.5,
  sessions,
  routerDir: () => '/sandbox/router',
  claudeRuntime: () => undefined,
});

try {
  const deviceId = 'dump-tools';
  runner.device(deviceId).connect(sessions);
  const selection = { agent: 'claude', model: null, effort: null } as const;
  const coordinatorId = coordinators.create({
    hostTag: 'dump-tools',
    createdBy: 'test-user',
    deviceId,
    cwd: '/sandbox',
    routerMode: 'isolated',
    defaults: { router: selection, default: selection },
  });
  coordinators.say(coordinatorId, 'List the tool schemas.');
  await setImmediate();
  const router = runner.of('start')[0]?.target;
  if (!router) throw new Error('the Router session was not created');

  const groups = { router: coordinators.toolsFor({ coordinatorId, sessionId: router }) };
  const workers = [
    { name: 'worker' },
    { name: 'advisor', role: 'advisor' },
    { name: 'verifier', role: 'verify' },
    { name: 'worker-tasks', can_write_tasks: true },
  ].map((worker) => {
    const opened = coordinators.callTool({ coordinatorId, sessionId: router }, 'open_worker', {
      ...worker,
      message: 'List the tool schemas.',
    });
    if (!opened.ok) throw new Error(opened.reason);
    const sessionId = coordinators.worker(coordinatorId, worker.name)?.sessions.at(-1)?.sessionId;
    if (!sessionId) throw new Error(`no session for ${worker.name}`);
    return [worker.name, coordinators.toolsFor({ coordinatorId, sessionId })] as const;
  });
  const tools = { ...groups, ...Object.fromEntries(workers) };
  for (const [group, list] of Object.entries(tools)) {
    if (!list.length) throw new Error(`no tools for ${group}`);
  }
  writeFileSync(output, `${JSON.stringify(tools, null, 2)}\n`);
} finally {
  coordinators.close();
  sessions.close();
  client.close();
}
