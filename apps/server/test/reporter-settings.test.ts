import { describe, expect, it } from '@vibench/test-kit';
import { startTestServer } from './support/harness.ts';
const SONNET = 'claude-sonnet-5-5';
const OPUS = 'claude-opus-5-5';
async function settingsServer() { return { server: await startTestServer() }; }
describe('Reporter settings', () => {
  it('defaults to the newest Sonnet and requires authentication', async () => {
    const { server } = await settingsServer();
    expect((await server.api.get('/api/side-agent-settings')).body.settings).toEqual({
      agent: 'claude',
      model: 'sonnet',
      effort: null,
      provider: 'subscription',
    });
    expect((await server.anonymous().get('/api/side-agent-settings')).status).toBe(401);
    expect((await server.anonymous().put('/api/side-agent-settings', { agent: 'claude', model: OPUS })).status).toBe(
      401,
    );
    const saved = await server.api.put('/api/side-agent-settings', {
      agent: 'claude',
      model: OPUS,
      effort: 'low',
      provider: 'api',
    });
    expect(saved.body.settings).toEqual({ agent: 'claude', model: OPUS, effort: 'low', provider: 'api' });
    expect((await server.api.get('/api/side-agent-settings')).body.settings).toEqual(saved.body.settings);
  });
  it('effort 不带或 null 都存为 null', async () => {
    const { server } = await settingsServer();
    await server.api.put('/api/side-agent-settings', { agent: 'claude', model: OPUS, effort: 'low' });
    expect(
      (await server.api.put('/api/side-agent-settings', { agent: 'claude', model: SONNET })).body.settings.effort,
    ).toBeNull();
  });

  it('只能选 Claude，model 要有内容，不接受别的字段', async () => {
    const { server } = await settingsServer();
    for (const body of [
      { agent: 'codex', model: 'gpt-6.1-sol' },
      { agent: 'claude', model: '' },
      { agent: 'claude', model: '   ' },
      { agent: 'claude' },
      { agent: 'claude', model: SONNET, extra: true },
    ]) {
      const response = await server.api.put('/api/side-agent-settings', body);
      expect(response.status, JSON.stringify(body)).toBe(400);
      expect(response.body.error.code).toBe('invalid_request');
    }
    expect((await server.api.get('/api/side-agent-settings')).body.settings.model).toBe('sonnet');
  });

  it('选过别的模型以后能存回 sonnet，又跟随最新的 Sonnet', async () => {
    const { server } = await settingsServer();
    const initial = (await server.api.get('/api/side-agent-settings')).body.settings;
    await server.api.put('/api/side-agent-settings', { agent: 'claude', model: OPUS, effort: 'low' });
    const back = await server.api.put('/api/side-agent-settings', { agent: 'claude', model: 'sonnet', effort: null });
    expect(back.body.settings).toEqual(initial);
  });
});
