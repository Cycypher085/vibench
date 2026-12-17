import { startedBy } from './support/engine.ts';
import { expect, it } from '@vibench/test-kit';
import { startTestServer, startSession } from './support/harness.ts';
import { waitFor } from './support/wait.ts';

it('persists a device halt, keeps requests detached, blocks input, and never auto resumes', async () => {
  const server = await startTestServer();
  const { dispatcher, sessionId, project } = await startSession(server);
  const guard = { state: 'halted', reason: ' manual pause\n', changedAt: new Date().toISOString() };
  dispatcher.send({ kind: 'claude.guard', guard });
  await waitFor(async () => (await server.api.get('/api/devices')).body.devices[0].claudeGuard?.state === 'halted');
  expect((await server.api.post(`/api/sessions/${sessionId}/messages`, { text: 'go' })).body.error.code).toBe('claude_halted');
  dispatcher.emit('event.session.ended.shutdown', { sessionId, payload: { reason: 'halted' } } as never);
  await waitFor(async () => (await server.api.get(`/api/sessions/${sessionId}`)).body.session.endReason === 'halted');
  const session = (await server.api.get(`/api/sessions/${sessionId}`)).body.session;
  expect(session.status).toBe('interrupted');
  const starts = dispatcher.commands.filter(c => c.name === 'session.start').length;
  dispatcher.send({ kind: 'claude.guard', guard: { ...guard, state: 'clear', reason: '' } });
  await waitFor(async () => (await server.api.get('/api/devices')).body.devices[0].claudeGuard?.state === 'clear');
  expect(dispatcher.commands.filter(c => c.name === 'session.start')).toHaveLength(starts);
  expect((await server.api.get('/api/devices')).body.devices.find((d: { id: string }) => d.id === project.deviceId).claudeGuard.state).toBe('clear');
});

it('rejects Claude starts while permitting Codex on the same protected device', async () => {
  const { createIssue, createProject } = await import('./support/harness.ts');
  const server = await startTestServer();
  const dispatcher = await server.connectDispatcher();
  const project = await createProject(server);
  dispatcher.send({ kind: 'claude.guard', guard: { state: 'stopping', reason: 'pause', changedAt: new Date().toISOString() } });
  await waitFor(async () => (await server.api.get('/api/devices')).body.devices[0].claudeGuard?.state === 'stopping');
  const claude = await createIssue(server, project.id, { start: false });
  const stopped = await server.api.post(`/api/issues/${claude.id}/start`);
  expect(stopped.status).toBe(409);
  expect(stopped.body.error.code).toBe('claude_halted');
  const codex = await startedBy(server, createIssue(server, project.id, { agent: 'codex', model: 'gpt-6.1-sol', effort: 'low', start: true }));
  expect(codex.run.session.agent).toBe('codex');
  expect(dispatcher.commands.some(c => c.name === 'session.start' && c.payload.agent === 'claude')).toBe(false);
});

it('preserves unanswered questions as detached when halt cancels the SDK callback', async () => {
  const { getItems } = await import('./support/harness.ts');
  const server = await startTestServer();
  const { dispatcher, sessionId } = await startSession(server, { planMode: true });
  dispatcher.emit('event.session.request.question', { sessionId, seq: 2 });
  dispatcher.emit('event.session.request_cancelled.shutdown', { sessionId, seq: 3, payload: { requestId: 'req_01', reason: 'halted' } } as never);
  dispatcher.emit('event.session.ended.shutdown', { sessionId, seq: 4, payload: { reason: 'halted' } } as never);
  await dispatcher.waitForAck(sessionId, 4);
  const items = await getItems(server, sessionId);
  expect(items.at(-2)).toMatchObject({ kind: 'request', state: 'pending', detached: true });
  expect(items.at(-1)).toMatchObject({ kind: 'session_interrupted' });
});

it('applies hello protection before reconciliation can schedule a Claude restart', async () => {
  const server = await startTestServer({ autoResume: true });
  const { dispatcher, sessionId } = await startSession(server);
  dispatcher.terminate();
  const next = await server.connectDispatcher({ hello: { claudeGuard: { state: 'halted', reason: 'startup protection', changedAt: new Date().toISOString() } }, restarted: true });
  await waitFor(async () => (await server.api.get(`/api/sessions/${sessionId}`)).body.session.status === 'interrupted');
  expect(next.commands.some(command => command.name === 'session.start')).toBe(false);
  expect((await server.api.post(`/api/sessions/${sessionId}/resume`, {})).body.error.code).toBe('claude_halted');
});
