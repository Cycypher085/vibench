import { expect, it } from '@vibench/test-kit';
import { DEVICE, openSession, rig } from './support/host.ts';

it('resolves the snapshotted account at dispatch without persisting the key', async () => {
  const r = await rig();
  const key = 'synthetic-test-key';
  r.host.resolveClaudeApi = (deviceId, userId) => {
    expect([deviceId, userId]).toEqual([DEVICE, 'principal']);
    return { ok: true, claudeAuth: { mode: 'api_key', apiKey: key }, version: 'test-version' };
  };
  const id = openSession(r, { provider: 'api', claudeCredentialUserId: 'principal' });
  await r.settle();
  const row = r.client.prepare('SELECT * FROM as_sessions WHERE id = ?').get(id);
  expect(row).toMatchObject({ provider: 'api', claude_credential_version: 'test-version' });
  expect(JSON.stringify(row)).not.toContain(key);
  expect(r.runner.commands.find((command) => command.target === id)?.payload).toMatchObject({
    claudeAuth: { mode: 'api_key', apiKey: key },
  });
});

it('settles a missing credential without writing a start command', async () => {
  const r = await rig();
  const id = openSession(r, { provider: 'api', claudeCredentialUserId: 'principal' });
  await r.settle();
  expect(r.runner.commands.find((command) => command.target === id)).toBeUndefined();
  expect(r.sessions.get(id)?.status).toBe('ended');
});
