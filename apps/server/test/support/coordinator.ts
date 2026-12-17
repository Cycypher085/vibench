import type { Hello, AgentInspection } from '@vibench/protocol';
import type { SessionEvent } from '@vibench/sessions';
import { users } from '../../src/db/schema.ts';
import type { FakeDispatcher } from './fake-dispatcher.ts';
import { loadFixture } from './fixtures.ts';
import { createProject, startTestServer, type TestServer } from './harness.ts';

export const hello = loadFixture<Hello>('hello');
export const deviceId = hello.dispatcher.id;
export const reportedHome = '/Volumes/vibench/test-home';
export const claudeModels: AgentInspection['models'] = [
  { id: 'claude-sonnet-5-5', displayName: 'Sonnet', isDefault: true, efforts: ['high'] },
  { id: 'claude-opus-5-5', displayName: 'Opus', isDefault: false, efforts: ['low', 'xhigh', 'max'] },
];
export const codexModels: AgentInspection['models'] = [
  { id: 'gpt-6.1-sol', displayName: 'Sol', isDefault: true, efforts: ['high'] },
];

export function inspect(
  dispatcher: FakeDispatcher,
  claude: Partial<AgentInspection> = {},
  codex: Partial<AgentInspection> = {},
): void {
  dispatcher.on('agent.inspect', ({ name, payload: { agent } }) => ({
    kind: 'result',
    name,
    ok: true,
    payload: {
      agent,
      installed: true,
      authenticated: true,
      models:
        agent === 'claude'
          ? claudeModels
          : agent === 'agy'
            ? [{ id: 'gemini-4-neon', displayName: 'Gemini 4 Neon', isDefault: true, efforts: ['low', 'high'] }]
            : codexModels,
      ...(agent === 'claude' ? claude : agent === 'codex' ? codex : {}),
    },
  }));
}

export const userId = (server: TestServer) => server.runtime.db.select({ id: users.id }).from(users).get()!.id;

export async function coordinatorProject(server?: TestServer) {
  server ??= await startTestServer();
  const dispatcher = await server.connectDispatcher({
    hello: { dispatcher: { ...hello.dispatcher, vibenchHome: reportedHome } },
    prepare: (connected) => {
      connected.ignore('device.check');
      connected.replyWith('repo.status', 'result.repo.status');
      inspect(connected);
    },
  });
  const project = await createProject(server);
  const host = server.runtime.coordinator;
  return { server, dispatcher, project, host, coordinators: host.coordinators, user: userId(server) };
}

export async function started(dispatcher: FakeDispatcher, sessionId: string, said: { effort?: string } = {}) {
  const event = loadFixture<Extract<SessionEvent, { name: 'session.started' }>>('event.session.started');
  const sent = dispatcher.emit('event.session.started', {
    sessionId,
    payload: { ...event.payload, ...said, mcpServers: [{ name: 'coordinator', status: 'connected' }] },
  });
  await dispatcher.waitForAck(sessionId, sent.seq);
}
